/*
  # Field agents fill in the businesses they brought in (saha ekibi işletme bilgilerini girebilir)

  An active field agent can now enter and update, for each business referred to them
  (`business_referrals.agent_id`), the catalogue an owner manages. Agents usually sit with the
  salon owner and set the business up together, or update prices later on the owner's behalf.

  1. What an agent can change
     - Services (name, description, price, duration, active), employees and the services each
       employee does, weekly working hours: the same tables and screens the owner uses. New
       permissive RLS policies (`*_field_agent`) sit next to the owner policies, which are unchanged.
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
REVOKE EXECUTE ON FUNCTION private.field_agent_business_ids(boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.field_agent_business_ids(boolean) TO authenticated, service_role;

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
-- Row level security: agent policies next to the owner policies
-- ---------------------------------------------------------------------------
-- Businesses: the agent reads their referred businesses whatever the status (pending ones are not
-- public). Writes go through field_agent_update_business below.
DROP POLICY IF EXISTS "businesses_select_field_agent" ON public.businesses;
CREATE POLICY "businesses_select_field_agent" ON public.businesses FOR SELECT TO authenticated
  USING (
    ((SELECT auth.jwt()) ->> 'is_anonymous')::boolean IS NOT TRUE
    AND id IN (SELECT private.field_agent_business_ids(false))
  );

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['services', 'employees', 'working_hours'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_select_field_agent', t);
    EXECUTE format($p$CREATE POLICY %I ON public.%I FOR SELECT TO authenticated
      USING (((SELECT auth.jwt()) ->> 'is_anonymous')::boolean IS NOT TRUE
             AND business_id IN (SELECT private.field_agent_business_ids(false)))$p$, t || '_select_field_agent', t);

    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_insert_field_agent', t);
    EXECUTE format($p$CREATE POLICY %I ON public.%I FOR INSERT TO authenticated
      WITH CHECK (((SELECT auth.jwt()) ->> 'is_anonymous')::boolean IS NOT TRUE
                  AND business_id IN (SELECT private.field_agent_business_ids(true)))$p$, t || '_insert_field_agent', t);

    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_update_field_agent', t);
    EXECUTE format($p$CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated
      USING (((SELECT auth.jwt()) ->> 'is_anonymous')::boolean IS NOT TRUE
             AND business_id IN (SELECT private.field_agent_business_ids(true)))
      WITH CHECK (((SELECT auth.jwt()) ->> 'is_anonymous')::boolean IS NOT TRUE
                  AND business_id IN (SELECT private.field_agent_business_ids(true)))$p$, t || '_update_field_agent', t);

    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_delete_field_agent', t);
    EXECUTE format($p$CREATE POLICY %I ON public.%I FOR DELETE TO authenticated
      USING (((SELECT auth.jwt()) ->> 'is_anonymous')::boolean IS NOT TRUE
             AND business_id IN (SELECT private.field_agent_business_ids(true)))$p$, t || '_delete_field_agent', t);
  END LOOP;
END;
$$;

DROP POLICY IF EXISTS "employee_services_select_field_agent" ON public.employee_services;
CREATE POLICY "employee_services_select_field_agent" ON public.employee_services FOR SELECT TO authenticated
  USING (
    ((SELECT auth.jwt()) ->> 'is_anonymous')::boolean IS NOT TRUE
    AND EXISTS (SELECT 1 FROM public.employees e
                WHERE e.id = employee_services.employee_id
                  AND e.business_id IN (SELECT private.field_agent_business_ids(false)))
  );

DROP POLICY IF EXISTS "employee_services_insert_field_agent" ON public.employee_services;
CREATE POLICY "employee_services_insert_field_agent" ON public.employee_services FOR INSERT TO authenticated
  WITH CHECK (
    ((SELECT auth.jwt()) ->> 'is_anonymous')::boolean IS NOT TRUE
    AND EXISTS (SELECT 1 FROM public.employees e
                JOIN public.services s ON s.business_id = e.business_id
                WHERE e.id = employee_services.employee_id
                  AND s.id = employee_services.service_id
                  AND e.business_id IN (SELECT private.field_agent_business_ids(true)))
  );

DROP POLICY IF EXISTS "employee_services_delete_field_agent" ON public.employee_services;
CREATE POLICY "employee_services_delete_field_agent" ON public.employee_services FOR DELETE TO authenticated
  USING (
    ((SELECT auth.jwt()) ->> 'is_anonymous')::boolean IS NOT TRUE
    AND EXISTS (SELECT 1 FROM public.employees e
                WHERE e.id = employee_services.employee_id
                  AND e.business_id IN (SELECT private.field_agent_business_ids(true)))
  );

-- Pictures: same folder layout as the owner (`<business id>/<kind>-....jpg`).
DROP POLICY IF EXISTS "business_media_read_field_agent" ON storage.objects;
CREATE POLICY "business_media_read_field_agent" ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'business-media'
    AND ((SELECT auth.jwt()) ->> 'is_anonymous')::boolean IS NOT TRUE
    AND (storage.foldername(name))[1] IN (SELECT id::text FROM private.field_agent_business_ids(false) AS id)
  );

DROP POLICY IF EXISTS "business_media_insert_field_agent" ON storage.objects;
CREATE POLICY "business_media_insert_field_agent" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'business-media'
    AND ((SELECT auth.jwt()) ->> 'is_anonymous')::boolean IS NOT TRUE
    AND (storage.foldername(name))[1] IN (SELECT id::text FROM private.field_agent_business_ids(true) AS id)
  );

DROP POLICY IF EXISTS "business_media_update_field_agent" ON storage.objects;
CREATE POLICY "business_media_update_field_agent" ON storage.objects FOR UPDATE TO authenticated
  USING (
    bucket_id = 'business-media'
    AND ((SELECT auth.jwt()) ->> 'is_anonymous')::boolean IS NOT TRUE
    AND (storage.foldername(name))[1] IN (SELECT id::text FROM private.field_agent_business_ids(true) AS id)
  )
  WITH CHECK (
    bucket_id = 'business-media'
    AND ((SELECT auth.jwt()) ->> 'is_anonymous')::boolean IS NOT TRUE
    AND (storage.foldername(name))[1] IN (SELECT id::text FROM private.field_agent_business_ids(true) AS id)
  );

DROP POLICY IF EXISTS "business_media_delete_field_agent" ON storage.objects;
CREATE POLICY "business_media_delete_field_agent" ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'business-media'
    AND ((SELECT auth.jwt()) ->> 'is_anonymous')::boolean IS NOT TRUE
    AND (storage.foldername(name))[1] IN (SELECT id::text FROM private.field_agent_business_ids(true) AS id)
  );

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
