/*
  # Field agents' profile and photo changes: the owner's notice opens the profile screen

  When a field agent changes a business's profile or photos (field_agent_update_business, used by the
  Profil and Fotoğraflar tabs of the field panel), the owner's notice "Saha temsilciniz işletmenizi
  güncelledi" opened the services screen (/isletme/hizmetler). It now opens the profile screen
  (/isletme/profil), the same as an admin's photo change (20261203170000_admin_business_photos.sql). The
  notice text also names photos. Service, staff and hours changes still open the services screen.

  1. What changes
     - New private.note_field_agent_business_edit(p_business, p_link): the former body of
       note_field_agent_edit, unchanged apart from the text and the link parameter (same throttle: one
       notice per referral every 6 hours, across all kinds of changes).
     - private.note_field_agent_edit(p_business) stays, same signature, and calls it with the services
       link (the catalogue trigger private.field_agent_edit_trigger calls it).
     - private.field_agent_update_business: unchanged apart from its last line, which passes the profile
       link. Same checks, same allowed fields, same error codes; grants unchanged (CREATE OR REPLACE).
  2. Rollback
     - Re-run the definitions of note_field_agent_edit and field_agent_update_business from
       20261130120000_field_agent_business_editing.sql, then
       DROP FUNCTION private.note_field_agent_business_edit(uuid, text).

  Error codes use the current prefix (VEYRA_); see YAYINLAMA-REHBERI.md, "Hata kodları: VEYRA_ → RANGO_".
*/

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
