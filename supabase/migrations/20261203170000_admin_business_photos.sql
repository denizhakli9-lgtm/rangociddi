/*
  # Admins update a business's photos (yöneticiler işletme fotoğraflarını güncelleyebilir)

  A Rango admin can change the logo, the cover picture and the gallery (up to 8 pictures) of ANY business
  from the admin panel (Yönetim → İşletmeler → Düzenle → Fotoğraflar). Field agents already could, for the
  businesses they brought in (field_agent_update_business, unchanged).

  1. What changes
     - `admin_update_business_media(p_business, p_patch)`: only `logo_url`, `cover_url` and `gallery` can be
       changed; keys left out keep their value; nothing is written when nothing changed. Other business
       fields (name, address, deposit, status...) are not reachable through it. Admins could already upload
       files to the business-media bucket (20261203130000_admin_business_editing.sql); `businesses` itself
       is still updatable directly by its owner only.
     - The owner is told through the same throttled notice as other admin edits (at most one every
       6 hours per business): "Rango ekibi işletmenizi güncelledi". The text now also names photos, and a
       photo change links to the profile screen (/isletme/profil) instead of services.
  2. Rollback
     - DROP FUNCTION public.admin_update_business_media(uuid, jsonb), private.admin_update_business_media(uuid, jsonb);
       the notice functions can stay (only the wording changed; the catalogue trigger behaves as before).

  Error codes use the current prefix (VEYRA_); the step-2 script of the error-code rename converts them
  with every other function (YAYINLAMA-REHBERI.md, "Hata kodları: VEYRA_ → RANGO_").
*/

-- ---------------------------------------------------------------------------
-- Owner notice: also names photos; the caller picks the screen it links to
-- ---------------------------------------------------------------------------
-- The body moves to a new two-argument function; the existing one-argument function (called by the
-- catalogue trigger) stays, unchanged in signature, and links to the services screen as before.
CREATE OR REPLACE FUNCTION private.note_admin_business_edit(p_business uuid, p_link text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = private, public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_owner uuid;
  v_name text;
  v_prev timestamptz;
  v_due boolean;
BEGIN
  IF v_uid IS NULL OR p_business IS NULL THEN RETURN; END IF;
  SELECT owner_id, name INTO v_owner, v_name FROM businesses WHERE id = p_business;
  -- The business is being deleted (cascade from its row): nothing to record.
  IF NOT FOUND THEN RETURN; END IF;
  -- An admin editing a business they own is just the owner.
  IF v_owner = v_uid THEN RETURN; END IF;

  -- One row per business; the row lock serialises concurrent edits, so the owner is told once.
  INSERT INTO admin_catalog_edits (business_id) VALUES (p_business) ON CONFLICT (business_id) DO NOTHING;
  SELECT notified_at INTO v_prev FROM admin_catalog_edits WHERE business_id = p_business FOR UPDATE;
  -- Sample businesses have no owner: record the edit, notify nobody.
  v_due := v_owner IS NOT NULL AND (v_prev IS NULL OR v_prev < now() - interval '6 hours');
  UPDATE admin_catalog_edits
  SET edited_by = v_uid,
      edited_at = now(),
      notified_at = CASE WHEN v_due THEN now() ELSE notified_at END
  WHERE business_id = p_business;
  IF v_due THEN
    PERFORM notify(v_owner, 'admin_catalog_edit', 'Rango ekibi işletmenizi güncelledi',
      'Rango ekibi ' || v_name || ' için hizmet, fiyat, çalışan, çalışma saati veya fotoğraf bilgilerinde değişiklik yaptı. Panelinizden kontrol edebilirsiniz.',
      coalesce(p_link, '/isletme/hizmetler'));
  END IF;
END;
$$;
REVOKE EXECUTE ON FUNCTION private.note_admin_business_edit(uuid, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.note_admin_catalog_edit(p_business uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = private, public
AS $$
BEGIN
  PERFORM private.note_admin_business_edit(p_business, '/isletme/hizmetler');
END;
$$;
REVOKE EXECUTE ON FUNCTION private.note_admin_catalog_edit(uuid) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Logo, cover and gallery of any business, for admins
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.admin_update_business_media(p_business uuid, p_patch jsonb)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = private, public
AS $$
DECLARE
  v_allowed constant text[] := ARRAY['logo_url', 'cover_url', 'gallery'];
  v_old businesses%ROWTYPE;
  v_new businesses%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'VEYRA_AUTH_REQUIRED'; END IF;
  PERFORM private.assert_active_member();
  IF NOT private.is_admin() THEN RAISE EXCEPTION 'VEYRA_FORBIDDEN'; END IF;
  IF p_patch IS NULL OR jsonb_typeof(p_patch) <> 'object' THEN RAISE EXCEPTION 'VEYRA_INVALID_INPUT'; END IF;
  IF EXISTS (SELECT 1 FROM jsonb_object_keys(p_patch) AS k WHERE k <> ALL (v_allowed)) THEN
    RAISE EXCEPTION 'VEYRA_INVALID_INPUT';
  END IF;
  -- Shapes: a picture is a text (or null to remove it); the gallery is a list of at most 8 texts.
  IF EXISTS (
    SELECT 1 FROM unnest(ARRAY['logo_url', 'cover_url']) AS k
    WHERE p_patch ? k
      AND (jsonb_typeof(p_patch -> k) NOT IN ('string', 'null') OR char_length(p_patch ->> k) > 2048)
  ) THEN
    RAISE EXCEPTION 'VEYRA_INVALID_INPUT';
  END IF;
  IF p_patch ? 'gallery' AND (
    jsonb_typeof(p_patch -> 'gallery') <> 'array'
    OR jsonb_array_length(p_patch -> 'gallery') > 8
    OR EXISTS (SELECT 1 FROM jsonb_array_elements(p_patch -> 'gallery') AS e
               WHERE jsonb_typeof(e) <> 'string' OR char_length(e #>> '{}') > 2048)
  ) THEN
    RAISE EXCEPTION 'VEYRA_INVALID_INPUT';
  END IF;

  -- NO KEY UPDATE: same lock an UPDATE takes; does not block bookings referencing the business.
  SELECT * INTO v_old FROM businesses WHERE id = p_business FOR NO KEY UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'VEYRA_NOT_FOUND'; END IF;
  -- Keys left out keep their current value.
  v_new := jsonb_populate_record(v_old, p_patch);
  -- Nothing changed: no write, no notification.
  IF (v_new.logo_url, v_new.cover_url, v_new.gallery) IS NOT DISTINCT FROM (v_old.logo_url, v_old.cover_url, v_old.gallery) THEN
    RETURN;
  END IF;

  UPDATE businesses
  SET logo_url = v_new.logo_url, cover_url = v_new.cover_url, gallery = v_new.gallery
  WHERE id = p_business;

  PERFORM private.note_admin_business_edit(p_business, '/isletme/profil');
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_update_business_media(p_business uuid, p_patch jsonb)
RETURNS void
LANGUAGE sql
SET search_path TO ''
AS $$ SELECT private.admin_update_business_media(p_business, p_patch); $$;

REVOKE ALL ON FUNCTION private.admin_update_business_media(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.admin_update_business_media(uuid, jsonb) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.admin_update_business_media(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_update_business_media(uuid, jsonb) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
