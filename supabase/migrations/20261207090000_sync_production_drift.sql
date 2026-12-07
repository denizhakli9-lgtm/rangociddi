/*
# Sync repo migrations with production schema drift (2026-12-07 audit)

Production received changes that never landed in supabase/migrations. This file restates them so a
database built from the repo matches production. Every statement is safe to re-run, and on production
itself it changes nothing (same definitions, same grants).

1. 20261203133058 admin_business_editing_rls
   RLS on private.admin_catalog_edits / private.admin_edit_policy_backup (already on in the repo version
   of admin_business_editing; restated). Production also has RLS on private.field_agent_policy_backup.
2. 20261203164058 rango_name_in_owner_notifications
   private.admin_set_business_status: owner notification text says "Rango" instead of "VEYRA".
   (The same migration also rewrote existing notification rows and renamed veyra -> rango in
   supabase_migrations.schema_migrations; those are data changes and are not repeated here.)
3. 20261203165708 admin_business_photos
   private.note_admin_business_edit(uuid, text) (new; notification link is a parameter and the text
   mentions photos), private.note_admin_catalog_edit delegates to it,
   private/public.admin_update_business_media(uuid, jsonb) (new RPC: admins edit logo, cover, gallery).
4. 20261203173905 field_agent_profile_notice_link
   private.note_field_agent_business_edit(uuid, text) (new), private.note_field_agent_edit delegates
   to it, private.field_agent_update_business sends the owner to /isletme/profil.
5. claim_first_admin: production closed the first-admin bootstrap (20261114200000 revokes EXECUTE from
   authenticated once an admin exists; production has one, a fresh repo database does not).
6. public.rls_auto_enable() + ensure_rls event trigger: Supabase platform safety net present on
   production; created here only when missing (never replaced).
*/

-- 1. RLS without policies on private bookkeeping tables (no client grants either).
ALTER TABLE private.admin_catalog_edits ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.admin_edit_policy_backup ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.field_agent_policy_backup ENABLE ROW LEVEL SECURITY;

-- 2. Rango name in business status notifications (exact production definition).
CREATE OR REPLACE FUNCTION private.admin_set_business_status(p_business uuid, p_status text, p_verified boolean, p_featured boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'private', 'public'
AS $function$
DECLARE
v_b businesses%ROWTYPE;
BEGIN
IF NOT is_admin() THEN RAISE EXCEPTION 'VEYRA_FORBIDDEN'; END IF;
IF p_status NOT IN ('pending','approved','rejected','suspended') THEN RAISE EXCEPTION 'VEYRA_INVALID_INPUT'; END IF;
SELECT * INTO v_b FROM businesses WHERE id = p_business;
IF NOT FOUND THEN RAISE EXCEPTION 'VEYRA_NOT_FOUND'; END IF;
UPDATE businesses SET status = p_status, is_verified = coalesce(p_verified, is_verified), is_featured = coalesce(p_featured, is_featured)
WHERE id = p_business;
IF v_b.status <> p_status THEN
PERFORM notify(v_b.owner_id, 'business_status',
CASE p_status WHEN 'approved' THEN 'İşletmeniz onaylandı'
WHEN 'rejected' THEN 'İşletme başvurunuz reddedildi'
WHEN 'suspended' THEN 'İşletmeniz askıya alındı'
ELSE 'İşletmeniz incelemeye alındı' END,
CASE p_status WHEN 'approved' THEN v_b.name || ' artık Rango''da yayında ve randevu alabilir.'
ELSE 'Detaylar için Rango destek ekibiyle iletişime geçebilirsiniz.' END,
'/isletme');
END IF;
END;
$function$;

REVOKE ALL ON FUNCTION private.admin_set_business_status(uuid, text, boolean, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.admin_set_business_status(uuid, text, boolean, boolean) TO authenticated, service_role;

-- 3. Admins update a business's photos (logo, cover, gallery).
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

-- 4. Field agents' profile and photo changes: the owner's notice opens the profile screen.
CREATE OR REPLACE FUNCTION private.note_field_agent_business_edit(p_business uuid, p_link text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = private, public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_b businesses%ROWTYPE;
  v_ref business_referrals%ROWTYPE;
  v_due boolean;
BEGIN
  IF v_uid IS NULL OR p_business IS NULL THEN RETURN; END IF;
  -- Business row first, then the referral: the same order as admin_set_business_agent.
  SELECT * INTO v_b FROM businesses WHERE id = p_business FOR NO KEY UPDATE;
  -- An agent editing a business they own themselves is just the owner.
  IF NOT FOUND OR v_b.owner_id IS NULL OR v_b.owner_id = v_uid THEN RETURN; END IF;
  SELECT * INTO v_ref FROM business_referrals
  WHERE business_id = p_business AND agent_id = v_uid
  FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;

  -- Throttled on the last notification, not the last edit (a reassigned referral starts afresh:
  -- business_referrals_reset_agent_edit clears agent_notified_at when agent_id changes).
  v_due := v_ref.agent_notified_at IS NULL OR v_ref.agent_notified_at < now() - interval '6 hours';
  UPDATE business_referrals
  SET agent_edited_at = now(),
      agent_notified_at = CASE WHEN v_due THEN now() ELSE agent_notified_at END
  WHERE business_id = p_business;
  IF v_due THEN
    PERFORM notify(v_b.owner_id, 'field_agent_edit', 'Saha temsilciniz işletmenizi güncelledi',
      'Rango saha temsilciniz ' || v_b.name || ' için hizmet, fiyat, çalışan, çalışma saati, profil veya fotoğraf bilgilerinde değişiklik yaptı. Panelinizden kontrol edebilirsiniz.',
      coalesce(p_link, '/isletme/hizmetler'));
  END IF;
END;
$$;
REVOKE EXECUTE ON FUNCTION private.note_field_agent_business_edit(uuid, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.note_field_agent_edit(p_business uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = private, public
AS $$
BEGIN
  PERFORM private.note_field_agent_business_edit(p_business, '/isletme/hizmetler');
END;
$$;
REVOKE EXECUTE ON FUNCTION private.note_field_agent_edit(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.field_agent_update_business(p_business uuid, p_patch jsonb)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = private, public
AS $$
DECLARE
  -- Deposit, cancellation window and auto-confirm stay with the owner.
  v_allowed constant text[] := ARRAY[
    'name', 'category_id', 'extra_category_ids', 'city', 'district', 'address', 'phone', 'email',
    'description', 'gender_focus', 'latitude', 'longitude', 'logo_url', 'cover_url', 'gallery'
  ];
  v_old businesses%ROWTYPE;
  v_new businesses%ROWTYPE;
BEGIN
  IF NOT private.is_field_agent() THEN RAISE EXCEPTION 'VEYRA_FORBIDDEN'; END IF;
  IF p_patch IS NULL OR jsonb_typeof(p_patch) <> 'object' THEN RAISE EXCEPTION 'VEYRA_INVALID_INPUT'; END IF;
  IF EXISTS (SELECT 1 FROM jsonb_object_keys(p_patch) AS k WHERE k <> ALL (v_allowed)) THEN
    RAISE EXCEPTION 'VEYRA_INVALID_INPUT';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM private.field_agent_business_ids(true) AS id WHERE id = p_business) THEN
    RAISE EXCEPTION 'VEYRA_NOT_FOUND';
  END IF;

  -- NO KEY UPDATE: same lock an UPDATE takes; does not block bookings referencing the business.
  SELECT * INTO v_old FROM businesses WHERE id = p_business FOR NO KEY UPDATE;
  -- Keys left out keep their current value.
  v_new := jsonb_populate_record(v_old, p_patch);
  -- Nothing changed: no write, no notification.
  IF (v_new.name, v_new.category_id, v_new.extra_category_ids, v_new.city, v_new.district, v_new.address,
      v_new.phone, v_new.email, v_new.description, v_new.gender_focus, v_new.latitude, v_new.longitude,
      v_new.logo_url, v_new.cover_url, v_new.gallery)
     IS NOT DISTINCT FROM
     (v_old.name, v_old.category_id, v_old.extra_category_ids, v_old.city, v_old.district, v_old.address,
      v_old.phone, v_old.email, v_old.description, v_old.gender_focus, v_old.latitude, v_old.longitude,
      v_old.logo_url, v_old.cover_url, v_old.gallery) THEN
    RETURN;
  END IF;

  UPDATE businesses SET
    name = v_new.name,
    category_id = v_new.category_id,
    extra_category_ids = v_new.extra_category_ids,
    city = v_new.city,
    district = v_new.district,
    address = v_new.address,
    phone = v_new.phone,
    email = v_new.email,
    description = v_new.description,
    gender_focus = v_new.gender_focus,
    latitude = v_new.latitude,
    longitude = v_new.longitude,
    logo_url = v_new.logo_url,
    cover_url = v_new.cover_url,
    gallery = v_new.gallery
  WHERE id = p_business;

  -- Only profile and photo fields can change here: the owner's notice opens the profile screen.
  PERFORM private.note_field_agent_business_edit(p_business, '/isletme/profil');
END;
$$;
-- CREATE OR REPLACE keeps the existing grants; restated so this file is complete on its own.
REVOKE ALL ON FUNCTION private.field_agent_update_business(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.field_agent_update_business(uuid, jsonb) TO authenticated;

-- 5. First-admin bootstrap is closed on production (an admin exists there).
REVOKE EXECUTE ON FUNCTION public.claim_first_admin() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION private.claim_first_admin() FROM PUBLIC, anon, authenticated;

-- 6. Supabase platform safety net (exists on hosted projects): auto-enable RLS on new public tables.
--    Created only when missing, so the platform's own copy is never replaced.
DO $do$
BEGIN
  IF to_regprocedure('public.rls_auto_enable()') IS NULL THEN
    EXECUTE $fn$
CREATE FUNCTION public.rls_auto_enable()
 RETURNS event_trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE
  cmd record;
  tbl name;
BEGIN
  FOR cmd IN
    SELECT *
    FROM pg_event_trigger_ddl_commands()
    WHERE command_tag IN ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
      AND object_type IN ('table','partitioned table')
  LOOP
     IF cmd.schema_name IS NOT NULL AND cmd.schema_name IN ('public') AND cmd.schema_name NOT IN ('pg_catalog','information_schema') AND cmd.schema_name NOT LIKE 'pg_toast%' AND cmd.schema_name NOT LIKE 'pg_temp%' THEN
      BEGIN
        SELECT c.relname INTO tbl FROM pg_catalog.pg_class c WHERE c.oid = cmd.objid;
        EXECUTE format('alter table if exists %I.%I enable row level security', cmd.schema_name, tbl);
        RAISE LOG 'rls_auto_enable: enabled RLS on %', cmd.object_identity;
      EXCEPTION
        WHEN OTHERS THEN
          RAISE LOG 'rls_auto_enable: failed to enable RLS on %', cmd.object_identity;
      END;
     ELSE
        RAISE LOG 'rls_auto_enable: skip % (either system schema or not in enforced list: %.)', cmd.object_identity, cmd.schema_name;
     END IF;
  END LOOP;
END;
$function$
$fn$;
    REVOKE EXECUTE ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated;
    GRANT EXECUTE ON FUNCTION public.rls_auto_enable() TO service_role;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_event_trigger WHERE evtname = 'ensure_rls') THEN
    CREATE EVENT TRIGGER ensure_rls ON ddl_command_end
      WHEN TAG IN ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
      EXECUTE FUNCTION public.rls_auto_enable();
  END IF;
END
$do$;

NOTIFY pgrst, 'reload schema';
