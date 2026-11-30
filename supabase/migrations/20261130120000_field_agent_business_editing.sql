/*
  # Field agents fill in the businesses they brought in (saha ekibi işletme bilgilerini girebilir)

  An active field agent can now enter and update, for each business referred to them
  (`business_referrals.agent_id`), the catalogue an owner manages. Agents usually sit with the
  salon owner and set the business up together, or update prices later on the owner's behalf.

  1. What an agent can change
     - Services (name, description, price, duration, active), employees and the services each
       employee does, weekly working hours: the same tables and screens the owner uses. The agent
       condition is OR-ed to the existing policies; what owners, customers and visitors may do is
       unchanged.
     - Business profile: name, categories, city / district / address, phone, e-mail, description,
       gender focus, map pin, logo, cover and gallery, through `field_agent_update_business`
       (allow-listed columns only). Pictures go to the business's folder in `business-media`.
  2. What stays with the owner (and admins)
     - Deposit, free-cancellation window and auto-confirm (money and refund rules), the payout
       account, appointments, calendar blocks, customers, reviews and earnings. Agents get no direct
       UPDATE on `businesses`; `businesses_update_owner` is unchanged.
     - Suspended businesses and businesses without an owner are read-only for the agent.
  3. The owner is told
     - The first agent change after 6 quiet hours notifies the owner ("Saha temsilciniz işletmenizi
       güncelledi"), so one editing session sends one notification.
     - `business_referrals.agent_edited_at`: when the agent last changed something.
  4. Access follows the referral
     - Every check reads the live referral and agent rows: an admin moving or clearing the referral
       (`admin_set_business_agent`), deactivating the agent, suspending or deleting the agent's
       account ends the access at once.
*/

ALTER TABLE public.business_referrals ADD COLUMN IF NOT EXISTS agent_edited_at timestamptz;

-- ---------------------------------------------------------------------------
-- Which businesses the signed-in agent may read / change
-- ---------------------------------------------------------------------------
-- Used as `business_id IN (SELECT private.field_agent_business_ids())` in policies: the subquery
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
    AND (NOT p_for_write OR (b.status <> 'suspended' AND b.owner_id IS NOT NULL));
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
  v_prev timestamptz;
  v_b businesses%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR p_business IS NULL THEN RETURN; END IF;
  SELECT agent_edited_at INTO v_prev FROM business_referrals
  WHERE business_id = p_business AND agent_id = v_uid
  FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;
  SELECT * INTO v_b FROM businesses WHERE id = p_business;
  -- An agent editing a business they own themselves is just the owner.
  IF NOT FOUND OR v_b.owner_id IS NULL OR v_b.owner_id = v_uid THEN RETURN; END IF;

  UPDATE business_referrals SET agent_edited_at = now() WHERE business_id = p_business;
  IF v_prev IS NULL OR v_prev < now() - interval '6 hours' THEN
    PERFORM notify(v_b.owner_id, 'field_agent_edit', 'Saha temsilciniz işletmenizi güncelledi',
      'Rango saha temsilciniz ' || v_b.name || ' için hizmet, fiyat, çalışan, çalışma saati veya profil bilgilerinde değişiklik yaptı. Panelinizden kontrol edebilirsiniz.',
      '/isletme/hizmetler');
  END IF;
END;
$$;
REVOKE EXECUTE ON FUNCTION private.note_field_agent_edit(uuid) FROM PUBLIC, anon, authenticated;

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
-- Row level security: the agent condition is added to the existing policies
-- ---------------------------------------------------------------------------
-- Each table keeps ONE permissive policy per role and command (the project has no
-- multiple_permissive_policies lint and keeps it that way). The current expression of each policy
-- is read from pg_policies and kept verbatim; the agent condition is OR-ed to it:
--   (<owner/admin/public condition as it is>) OR (<not anonymous> AND <referred by this agent>)
-- Idempotent: a policy that already mentions field_agent_business_ids is left alone.
-- Re-run this file after re-running 20261114200000_rango_security_hardening.sql (that file
-- recreates some of these policies without the agent condition).
--
-- Businesses: the agent reads their referred businesses whatever the status (pending ones are not
-- public). There is still no agent UPDATE on businesses: profile changes go through
-- field_agent_update_business below.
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
    ARRAY['public', 'employees', 'employees_delete', v_write],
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
    -- Pictures: same folder layout as the owner (`<business id>/<kind>-....jpg`).
    ARRAY['storage', 'objects', 'business_media_read_owner', v_media_read],
    ARRAY['storage', 'objects', 'business_media_insert_owner', v_media_write],
    ARRAY['storage', 'objects', 'business_media_update_owner', v_media_write],
    ARRAY['storage', 'objects', 'business_media_delete_owner', v_media_write]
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

  SELECT * INTO v_old FROM businesses WHERE id = p_business FOR UPDATE;
  -- Keys left out keep their current value.
  v_new := jsonb_populate_record(v_old, p_patch);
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
