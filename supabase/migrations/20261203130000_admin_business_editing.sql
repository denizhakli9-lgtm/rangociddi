/*
  # Admins edit a business's services, prices, staff and hours (yöneticiler işletme kataloğunu düzenleyebilir)

  A Rango admin (`private.is_admin()`: role 'admin', not suspended) can now add, change and remove the
  catalogue an owner manages, for ANY business (pending, approved, suspended, rejected, sample):
  services and prices, employees and the services each employee does, weekly working hours. The
  admin panel opens the owner's own screens for that business (Yönetim → İşletmeler → Düzenle).

  1. What changes
     - The admin condition is OR-ed to the existing write policies of services, employees,
       employee_services and working_hours, and to the business-media upload/read policies (staff
       photos). Every policy keeps its current expression verbatim; what owners, field agents,
       customers and visitors may do is unchanged. Admins could already READ all of these rows.
     - employees_delete is not extended: the screens deactivate staff instead (a hard delete would
       also remove the owner's calendar blocks for that employee). Same rule as field agents.
     - employee_services: the employee and the service must belong to the same business.
     - No change to `businesses` (status, deposit, cancellation window, auto-confirm, payout account,
       appointments and calendar blocks stay with the owner / existing admin tools).
  2. The owner is told
     - An admin change notifies the owner ("Rango ekibi işletmenizi güncelledi"), at most once every
       6 hours per business (throttled on the last NOTIFICATION, so frequent edits cannot keep it
       silent). Sample businesses (no owner) and an admin editing their own business notify nobody.
     - `private.admin_catalog_edits` records who changed a business's catalogue last and when.
  3. Rollback
     - The original text of every policy changed here is kept in `private.admin_edit_policy_backup`
       (see YAYINLAMA-REHBERI.md for the restore snippet). Restore this backup BEFORE the field agent
       one (`private.field_agent_policy_backup`) if both are ever rolled back.

  Idempotent: a policy that already mentions is_admin is left alone; triggers are re-created.
  Re-run this file after re-running 20261114200000_rango_security_hardening.sql or
  20261130120000_field_agent_business_editing.sql (they recreate or rewrite some of these policies).
*/

-- ---------------------------------------------------------------------------
-- Who changed a business's catalogue last, and when the owner was last told
-- ---------------------------------------------------------------------------
-- No foreign key on purpose: the trigger below also runs while a business is being deleted (its
-- services and staff cascade), and a missing parent row must never block that delete.
CREATE TABLE IF NOT EXISTS private.admin_catalog_edits (
  business_id uuid PRIMARY KEY,
  edited_by uuid,
  edited_at timestamptz,
  notified_at timestamptz
);
REVOKE ALL ON private.admin_catalog_edits FROM PUBLIC, anon, authenticated;
ALTER TABLE private.admin_catalog_edits ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION private.note_admin_catalog_edit(p_business uuid)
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
      'Rango ekibi ' || v_name || ' için hizmet, fiyat, çalışan veya çalışma saati bilgilerinde değişiklik yaptı. Panelinizden kontrol edebilirsiniz.',
      '/isletme/hizmetler');
  END IF;
END;
$$;
REVOKE EXECUTE ON FUNCTION private.note_admin_catalog_edit(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.admin_catalog_edit_trigger()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = private, public
AS $$
DECLARE
  v_business uuid;
BEGIN
  -- Quick exit for everyone who is not an admin (owners, field agents, background jobs).
  IF auth.uid() IS NULL OR NOT private.is_admin() THEN
    RETURN NULL;
  END IF;
  IF TG_TABLE_NAME = 'employee_services' THEN
    SELECT e.business_id INTO v_business FROM employees e WHERE e.id = coalesce(NEW.employee_id, OLD.employee_id);
  ELSE
    v_business := coalesce(NEW.business_id, OLD.business_id);
  END IF;
  PERFORM private.note_admin_catalog_edit(v_business);
  RETURN NULL;
END;
$$;
REVOKE EXECUTE ON FUNCTION private.admin_catalog_edit_trigger() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS services_admin_edit ON public.services;
CREATE TRIGGER services_admin_edit AFTER INSERT OR UPDATE OR DELETE ON public.services
  FOR EACH ROW EXECUTE FUNCTION private.admin_catalog_edit_trigger();
DROP TRIGGER IF EXISTS employees_admin_edit ON public.employees;
CREATE TRIGGER employees_admin_edit AFTER INSERT OR UPDATE OR DELETE ON public.employees
  FOR EACH ROW EXECUTE FUNCTION private.admin_catalog_edit_trigger();
DROP TRIGGER IF EXISTS employee_services_admin_edit ON public.employee_services;
CREATE TRIGGER employee_services_admin_edit AFTER INSERT OR UPDATE OR DELETE ON public.employee_services
  FOR EACH ROW EXECUTE FUNCTION private.admin_catalog_edit_trigger();
DROP TRIGGER IF EXISTS working_hours_admin_edit ON public.working_hours;
CREATE TRIGGER working_hours_admin_edit AFTER INSERT OR UPDATE OR DELETE ON public.working_hours
  FOR EACH ROW EXECUTE FUNCTION private.admin_catalog_edit_trigger();

-- ---------------------------------------------------------------------------
-- Row level security: the admin condition is added to the existing policies
-- ---------------------------------------------------------------------------
-- Same method as 20261130120000_field_agent_business_editing.sql: one permissive policy per table,
-- role and command; the current expression is read from pg_policies and kept verbatim:
--   (<current condition>) OR (<not anonymous> AND <signed-in admin> [AND <extra check>])
-- `(SELECT private.is_admin())` runs once per statement.
CREATE TABLE IF NOT EXISTS private.admin_edit_policy_backup (
  schemaname name NOT NULL,
  tablename name NOT NULL,
  policyname name NOT NULL,
  qual text,
  with_check text,
  saved_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (schemaname, tablename, policyname)
);
REVOKE ALL ON private.admin_edit_policy_backup FROM PUBLIC, anon, authenticated;
ALTER TABLE private.admin_edit_policy_backup ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  v_anon constant text := '((((SELECT auth.jwt()) ->> ''is_anonymous''))::boolean IS NOT TRUE)';
  v_admin constant text := '(SELECT private.is_admin())';
  -- schema, table, policy, extra condition ('' = none)
  v_targets constant text[][] := ARRAY[
    ARRAY['public', 'services', 'services_insert', ''],
    ARRAY['public', 'services', 'services_update', ''],
    ARRAY['public', 'services', 'services_delete', ''],
    ARRAY['public', 'employees', 'employees_insert', ''],
    ARRAY['public', 'employees', 'employees_update', ''],
    ARRAY['public', 'working_hours', 'working_hours_insert', ''],
    ARRAY['public', 'working_hours', 'working_hours_update', ''],
    ARRAY['public', 'working_hours', 'working_hours_delete', ''],
    -- Employee and service must belong to the same business.
    ARRAY['public', 'employee_services', 'employee_services_insert',
      'EXISTS (SELECT 1 FROM public.employees e JOIN public.services s ON s.business_id = e.business_id WHERE e.id = employee_services.employee_id AND s.id = employee_services.service_id)'],
    ARRAY['public', 'employee_services', 'employee_services_delete', ''],
    -- Staff photos: new files in the business-media bucket, and reading them back. No UPDATE/DELETE
    -- arm: the screens never overwrite or remove pictures.
    ARRAY['storage', 'objects', 'business_media_insert_owner', 'bucket_id = ''business-media'''],
    ARRAY['storage', 'objects', 'business_media_read_owner', 'bucket_id = ''business-media''']
  ];
  t text[];
  r record;
  v_cond text;
BEGIN
  FOREACH t SLICE 1 IN ARRAY v_targets LOOP
    SELECT qual, with_check INTO r FROM pg_policies WHERE schemaname = t[1] AND tablename = t[2] AND policyname = t[3];
    -- A missing policy means the schema is not what this file was written for: stop rather than half-apply.
    IF NOT FOUND THEN RAISE EXCEPTION 'policy %.%.% not found', t[1], t[2], t[3]; END IF;
    IF coalesce(r.qual, '') || coalesce(r.with_check, '') LIKE '%is_admin%' THEN CONTINUE; END IF;
    INSERT INTO private.admin_edit_policy_backup (schemaname, tablename, policyname, qual, with_check)
    VALUES (t[1], t[2], t[3], r.qual, r.with_check)
    ON CONFLICT (schemaname, tablename, policyname) DO UPDATE
      SET qual = EXCLUDED.qual, with_check = EXCLUDED.with_check, saved_at = now();
    v_cond := '(' || v_anon || ' AND ' || v_admin || CASE WHEN t[4] <> '' THEN ' AND (' || t[4] || ')' ELSE '' END || ')';
    IF r.qual IS NOT NULL THEN
      EXECUTE format('ALTER POLICY %I ON %I.%I USING ((%s) OR %s)', t[3], t[1], t[2], r.qual, v_cond);
    END IF;
    IF r.with_check IS NOT NULL THEN
      EXECUTE format('ALTER POLICY %I ON %I.%I WITH CHECK ((%s) OR %s)', t[3], t[1], t[2], r.with_check, v_cond);
    END IF;
  END LOOP;
END;
$$;
