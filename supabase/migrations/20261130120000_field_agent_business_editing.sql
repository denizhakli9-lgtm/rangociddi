/*
  # Field agents fill in the businesses they brought in (saha ekibi işletme bilgilerini girebilir)

  An active field agent can now enter and update, for each business referred to them
  (`business_referrals.agent_id`), the catalogue an owner manages. Agents usually sit with the
  salon owner and set the business up together, or update prices later on the owner's behalf.

  1. What an agent can change
     - Services (name, description, price, duration, active), employees and the services each
       employee does, weekly working hours: the same tables and screens the owner uses. The agent
       condition is OR-ed to the existing policies; what owners, customers and visitors may do is
       unchanged. Employees are only deactivated, never hard-deleted, by agents (a hard delete would
       also remove the owner's calendar blocks for that employee).
     - Business profile: name, categories, city / district / address, phone, e-mail, description,
       gender focus, map pin, logo, cover and gallery, through `field_agent_update_business`
       (allow-listed columns only). Pictures are uploaded to the business's folder in
       `business-media`; agents can add and read pictures there but not overwrite, move or delete
       existing files (the owner's live logo, cover and gallery stay safe).
  2. What stays with the owner (and admins)
     - Deposit, free-cancellation window and auto-confirm (money and refund rules), the payout
       account, appointments, calendar blocks, customers, reviews and earnings. Agents get no direct
       UPDATE on `businesses`; `businesses_update_owner` is unchanged.
     - Read-only for the agent: suspended businesses, businesses without an owner, and businesses
       whose owner account is suspended or deleted (same rule as the owner's own write access).
     - A row cannot be moved to another business by an agent (`business_id` is locked unless the
       caller owns both businesses, or is an admin), so an agent cannot shift staff, services or
       hours between owners.
  3. The owner is told
     - An agent change notifies the owner ("Saha temsilciniz işletmenizi güncelledi") unless the
       owner was already notified about this agent in the last 6 hours. The throttle runs on the
       time of the last NOTIFICATION (`agent_notified_at`), so frequent edits cannot keep it silent;
       a referral moved to another agent notifies again on the new agent's first change.
     - `business_referrals.agent_edited_at`: when the agent last changed something.
     - A profile save that changes nothing writes and announces nothing.
  4. Access follows the referral
     - Every check reads the live referral and agent rows: an admin moving or clearing the referral
       (`admin_set_business_agent`), deactivating the agent, suspending or deleting the agent's
       account ends the access at once.
  5. Rollback
     - The original text of every policy changed here is kept in `private.field_agent_policy_backup`
       (see YAYINLAMA-REHBERI.md for the restore snippet).

  Locking: every agent path locks the business row before the referral row, like
  admin_set_business_agent. field_agent_set_business_status (an existing agent function that did
  it the other way round) is re-created here with that order; its behaviour is otherwise unchanged.
*/

ALTER TABLE public.business_referrals ADD COLUMN IF NOT EXISTS agent_edited_at timestamptz;
ALTER TABLE public.business_referrals ADD COLUMN IF NOT EXISTS agent_notified_at timestamptz;

-- ---------------------------------------------------------------------------
-- Which businesses the signed-in agent may read / change
-- ---------------------------------------------------------------------------
-- Used as `business_id IN (SELECT private.field_agent_business_ids(...))` in policies: the subquery
-- runs once per statement, and returns nothing for anyone who is not an active field agent.
CREATE OR REPLACE FUNCTION private.field_agent_business_ids(p_for_write boolean DEFAULT true)
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = private, public
AS $$
  SELECT r.business_id
  FROM public.business_referrals r
  JOIN public.businesses b ON b.id = r.business_id
  WHERE r.agent_id = auth.uid()
    AND private.is_field_agent()
    AND (NOT p_for_write OR (
      b.status <> 'suspended'
      AND EXISTS (SELECT 1 FROM public.profiles p
                  WHERE p.id = b.owner_id AND NOT p.is_suspended AND p.deleted_at IS NULL)
    ));
$$;
REVOKE EXECUTE ON FUNCTION private.field_agent_business_ids(boolean) FROM PUBLIC;
-- anon too: the public read policies (anon, authenticated) reference it, and Postgres checks EXECUTE
-- even for visitors (see 20261106120215). For anon it returns nothing (no auth.uid()).
GRANT EXECUTE ON FUNCTION private.field_agent_business_ids(boolean) TO anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Owner notification
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.note_field_agent_edit(p_business uuid)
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
      'Rango saha temsilciniz ' || v_b.name || ' için hizmet, fiyat, çalışan, çalışma saati veya profil bilgilerinde değişiklik yaptı. Panelinizden kontrol edebilirsiniz.',
      '/isletme/hizmetler');
  END IF;
END;
$$;
REVOKE EXECUTE ON FUNCTION private.note_field_agent_edit(uuid) FROM PUBLIC, anon, authenticated;

-- A referral moved to another agent (admin_set_business_agent, or by hand) starts with a clean slate,
-- so the new agent's first change is announced.
CREATE OR REPLACE FUNCTION private.reset_agent_edit_on_reassign()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = private, public
AS $$
BEGIN
  NEW.agent_edited_at := NULL;
  NEW.agent_notified_at := NULL;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION private.reset_agent_edit_on_reassign() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS business_referrals_reset_agent_edit ON public.business_referrals;
CREATE TRIGGER business_referrals_reset_agent_edit
  BEFORE UPDATE OF agent_id ON public.business_referrals
  FOR EACH ROW
  WHEN (NEW.agent_id IS DISTINCT FROM OLD.agent_id)
  EXECUTE FUNCTION private.reset_agent_edit_on_reassign();

CREATE OR REPLACE FUNCTION private.field_agent_edit_trigger()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = private, public
AS $$
DECLARE
  v_business uuid;
BEGIN
  -- Quick exit for everyone who is not a field agent (owners, admins, background jobs).
  IF auth.uid() IS NULL OR NOT EXISTS (SELECT 1 FROM field_agents WHERE user_id = auth.uid()) THEN
    RETURN NULL;
  END IF;
  IF TG_TABLE_NAME = 'employee_services' THEN
    SELECT e.business_id INTO v_business FROM employees e WHERE e.id = coalesce(NEW.employee_id, OLD.employee_id);
  ELSE
    v_business := coalesce(NEW.business_id, OLD.business_id);
  END IF;
  PERFORM private.note_field_agent_edit(v_business);
  RETURN NULL;
END;
$$;
REVOKE EXECUTE ON FUNCTION private.field_agent_edit_trigger() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS services_field_agent_edit ON public.services;
CREATE TRIGGER services_field_agent_edit AFTER INSERT OR UPDATE OR DELETE ON public.services
  FOR EACH ROW EXECUTE FUNCTION private.field_agent_edit_trigger();
DROP TRIGGER IF EXISTS employees_field_agent_edit ON public.employees;
CREATE TRIGGER employees_field_agent_edit AFTER INSERT OR UPDATE OR DELETE ON public.employees
  FOR EACH ROW EXECUTE FUNCTION private.field_agent_edit_trigger();
DROP TRIGGER IF EXISTS employee_services_field_agent_edit ON public.employee_services;
CREATE TRIGGER employee_services_field_agent_edit AFTER INSERT OR UPDATE OR DELETE ON public.employee_services
  FOR EACH ROW EXECUTE FUNCTION private.field_agent_edit_trigger();
DROP TRIGGER IF EXISTS working_hours_field_agent_edit ON public.working_hours;
CREATE TRIGGER working_hours_field_agent_edit AFTER INSERT OR UPDATE OR DELETE ON public.working_hours
  FOR EACH ROW EXECUTE FUNCTION private.field_agent_edit_trigger();

-- ---------------------------------------------------------------------------
-- business_id is locked for agents
-- ---------------------------------------------------------------------------
-- RLS checks the old row (USING) and the new row (WITH CHECK) separately, so an agent referred to two
-- businesses could otherwise move a row from one owner to the other. Only a caller who owns both
-- sides (an owner moving between their own businesses, as before), an admin, or a server-side job
-- (no auth.uid()) may change business_id.
CREATE OR REPLACE FUNCTION private.lock_business_id_for_agents()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = private, public
AS $$
BEGIN
  IF NEW.business_id IS DISTINCT FROM OLD.business_id
     AND auth.uid() IS NOT NULL
     AND NOT (private.owns_business(OLD.business_id) AND private.owns_business(NEW.business_id))
     AND NOT private.is_admin() THEN
    RAISE EXCEPTION 'VEYRA_FORBIDDEN';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION private.lock_business_id_for_agents() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS services_lock_business_id ON public.services;
CREATE TRIGGER services_lock_business_id BEFORE UPDATE OF business_id ON public.services
  FOR EACH ROW EXECUTE FUNCTION private.lock_business_id_for_agents();
DROP TRIGGER IF EXISTS employees_lock_business_id ON public.employees;
CREATE TRIGGER employees_lock_business_id BEFORE UPDATE OF business_id ON public.employees
  FOR EACH ROW EXECUTE FUNCTION private.lock_business_id_for_agents();
DROP TRIGGER IF EXISTS working_hours_lock_business_id ON public.working_hours;
CREATE TRIGGER working_hours_lock_business_id BEFORE UPDATE OF business_id ON public.working_hours
  FOR EACH ROW EXECUTE FUNCTION private.lock_business_id_for_agents();

-- ---------------------------------------------------------------------------
-- Row level security: the agent condition is added to the existing policies
-- ---------------------------------------------------------------------------
-- Each table keeps ONE permissive policy per role and command (the project has no
-- multiple_permissive_policies lint and keeps it that way). The current expression of each policy
-- is read from pg_policies and kept verbatim; the agent condition is OR-ed to it:
--   (<owner/admin/public condition as it is>) OR (<not anonymous> AND <referred by this agent>)
-- The original text is saved in private.field_agent_policy_backup first (rollback).
-- Idempotent: a policy that already mentions field_agent_business_ids is left alone.
-- Re-run this file after re-running 20261114200000_rango_security_hardening.sql (that file
-- recreates some of these policies without the agent condition).
--
-- Businesses: the agent reads their referred businesses whatever the status (pending ones are not
-- public). There is still no agent UPDATE on businesses: profile changes go through
-- field_agent_update_business below. employees_delete is not extended: agents deactivate staff.
CREATE TABLE IF NOT EXISTS private.field_agent_policy_backup (
  schemaname name NOT NULL,
  tablename name NOT NULL,
  policyname name NOT NULL,
  qual text,
  with_check text,
  saved_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (schemaname, tablename, policyname)
);
REVOKE ALL ON private.field_agent_policy_backup FROM PUBLIC, anon, authenticated;

DO $$
DECLARE
  v_anon constant text := '((((SELECT auth.jwt()) ->> ''is_anonymous''))::boolean IS NOT TRUE)';
  v_read constant text := 'business_id IN (SELECT private.field_agent_business_ids(false))';
  v_write constant text := 'business_id IN (SELECT private.field_agent_business_ids(true))';
  v_media_read constant text := '(bucket_id = ''business-media'' AND (storage.foldername(name))[1] IN (SELECT id::text FROM private.field_agent_business_ids(false) AS id))';
  v_media_write constant text := '(bucket_id = ''business-media'' AND (storage.foldername(name))[1] IN (SELECT id::text FROM private.field_agent_business_ids(true) AS id))';
  -- schema, table, policy, agent condition
  v_targets constant text[][] := ARRAY[
    ARRAY['public', 'businesses', 'businesses_select_auth', 'id IN (SELECT private.field_agent_business_ids(false))'],
    ARRAY['public', 'services', 'services_select', v_read],
    ARRAY['public', 'services', 'services_insert', v_write],
    ARRAY['public', 'services', 'services_update', v_write],
    ARRAY['public', 'services', 'services_delete', v_write],
    ARRAY['public', 'employees', 'employees_select', v_read],
    ARRAY['public', 'employees', 'employees_insert', v_write],
    ARRAY['public', 'employees', 'employees_update', v_write],
    ARRAY['public', 'working_hours', 'working_hours_select', v_read],
    ARRAY['public', 'working_hours', 'working_hours_insert', v_write],
    ARRAY['public', 'working_hours', 'working_hours_update', v_write],
    ARRAY['public', 'working_hours', 'working_hours_delete', v_write],
    ARRAY['public', 'employee_services', 'employee_services_select',
      'employee_id IN (SELECT e.id FROM public.employees e WHERE e.business_id IN (SELECT private.field_agent_business_ids(false)))'],
    -- Employee and service must belong to the same business the agent may change.
    ARRAY['public', 'employee_services', 'employee_services_insert',
      'EXISTS (SELECT 1 FROM public.employees e JOIN public.services s ON s.business_id = e.business_id WHERE e.id = employee_services.employee_id AND s.id = employee_services.service_id AND e.business_id IN (SELECT private.field_agent_business_ids(true)))'],
    ARRAY['public', 'employee_services', 'employee_services_delete',
      'employee_id IN (SELECT e.id FROM public.employees e WHERE e.business_id IN (SELECT private.field_agent_business_ids(true)))'],
    -- Pictures: same folder layout as the owner (`<business id>/<kind>-....jpg`). Upload (new files
    -- only; the app never overwrites) and read. No UPDATE/DELETE arm: an agent must not replace,
    -- move or remove the owner's live pictures behind the profile, which would not notify anyone.
    ARRAY['storage', 'objects', 'business_media_read_owner', v_media_read],
    ARRAY['storage', 'objects', 'business_media_insert_owner', v_media_write]
  ];
  t text[];
  r record;
  v_cond text;
BEGIN
  FOREACH t SLICE 1 IN ARRAY v_targets LOOP
    SELECT qual, with_check INTO r FROM pg_policies WHERE schemaname = t[1] AND tablename = t[2] AND policyname = t[3];
    -- A missing policy means the schema is not what this file was written for: stop rather than half-apply.
    IF NOT FOUND THEN RAISE EXCEPTION 'policy %.%.% not found', t[1], t[2], t[3]; END IF;
    IF coalesce(r.qual, '') || coalesce(r.with_check, '') LIKE '%field_agent_business_ids%' THEN CONTINUE; END IF;
    INSERT INTO private.field_agent_policy_backup (schemaname, tablename, policyname, qual, with_check)
    VALUES (t[1], t[2], t[3], r.qual, r.with_check)
    ON CONFLICT (schemaname, tablename, policyname) DO UPDATE
      SET qual = EXCLUDED.qual, with_check = EXCLUDED.with_check, saved_at = now();
    v_cond := '(' || v_anon || ' AND ' || t[4] || ')';
    IF r.qual IS NOT NULL THEN
      EXECUTE format('ALTER POLICY %I ON %I.%I USING ((%s) OR %s)', t[3], t[1], t[2], r.qual, v_cond);
    END IF;
    IF r.with_check IS NOT NULL THEN
      EXECUTE format('ALTER POLICY %I ON %I.%I WITH CHECK ((%s) OR %s)', t[3], t[1], t[2], r.with_check, v_cond);
    END IF;
  END LOOP;
END;
$$;

-- ---------------------------------------------------------------------------
-- Existing agent approval: same behaviour, business row locked before the referral row
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.field_agent_set_business_status(p_business uuid, p_status text, p_reason text DEFAULT '')
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = private, public
AS $$
DECLARE
  v_b businesses%ROWTYPE;
  v_ref business_referrals%ROWTYPE;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
BEGIN
  IF NOT private.is_field_agent() THEN RAISE EXCEPTION 'VEYRA_FORBIDDEN'; END IF;
  IF p_status NOT IN ('approved', 'rejected') OR char_length(coalesce(v_reason, '')) > 500 THEN
    RAISE EXCEPTION 'VEYRA_INVALID_INPUT';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM business_referrals WHERE business_id = p_business AND agent_id = auth.uid()) THEN
    RAISE EXCEPTION 'VEYRA_NOT_FOUND';
  END IF;
  SELECT * INTO v_b FROM businesses WHERE id = p_business FOR UPDATE;
  SELECT * INTO v_ref FROM business_referrals WHERE business_id = p_business AND agent_id = auth.uid() FOR UPDATE;
  -- Moved to another agent while we waited for the lock.
  IF NOT FOUND THEN RAISE EXCEPTION 'VEYRA_NOT_FOUND'; END IF;
  IF v_b.owner_id IS NULL OR v_b.owner_id = auth.uid() THEN RAISE EXCEPTION 'VEYRA_FORBIDDEN'; END IF;
  -- Pending applications only; a rejection can be reopened only by the agent who made it.
  IF NOT (v_b.status = 'pending'
          OR (v_b.status = 'rejected' AND p_status = 'approved' AND v_ref.agent_rejected_at IS NOT NULL)) THEN
    RAISE EXCEPTION 'VEYRA_INVALID_STATE';
  END IF;

  UPDATE businesses SET status = p_status WHERE id = v_b.id;
  UPDATE business_referrals SET agent_rejected_at = CASE WHEN p_status = 'rejected' THEN now() END
  WHERE business_id = v_b.id;
  PERFORM notify(v_b.owner_id, 'business_status',
    CASE p_status WHEN 'approved' THEN 'İşletmeniz onaylandı' ELSE 'İşletme başvurunuz reddedildi' END,
    CASE p_status WHEN 'approved' THEN v_b.name || ' artık Rango''da yayında ve randevu alabilir.'
                  ELSE coalesce('Neden: ' || v_reason || '. ', '') || 'Bilgilerinizi güncelleyip tekrar başvurabilir veya destek ekibimizle iletişime geçebilirsiniz.' END,
    '/isletme');
END;
$$;

-- ---------------------------------------------------------------------------
-- Business profile (allow-listed columns)
-- ---------------------------------------------------------------------------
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

  PERFORM private.note_field_agent_edit(p_business);
END;
$$;

CREATE OR REPLACE FUNCTION public.field_agent_update_business(p_business uuid, p_patch jsonb) RETURNS void
LANGUAGE sql SECURITY INVOKER SET search_path = ''
AS $$ SELECT private.field_agent_update_business(p_business, p_patch); $$;

REVOKE EXECUTE ON FUNCTION private.field_agent_update_business(uuid, jsonb) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.field_agent_update_business(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.field_agent_update_business(uuid, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.field_agent_update_business(uuid, jsonb) TO authenticated;
