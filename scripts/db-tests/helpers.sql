-- Test helpers (schema dbt), applied by run.sh to the throwaway test database after the migrations.
-- Tests run as postgres and switch identity with dbt.login(uid) / dbt.anon() / dbt.logout(), the way PostgREST
-- does for an API request (role + request.jwt.claims). Values are kept in dbt.vars (rolled back with each test).
CREATE SCHEMA IF NOT EXISTS dbt;
GRANT USAGE ON SCHEMA dbt TO anon, authenticated, service_role;

CREATE TABLE IF NOT EXISTS dbt.vars (name text PRIMARY KEY, val text);
GRANT SELECT, INSERT, UPDATE ON dbt.vars TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION dbt.set(p_name text, p_val text) RETURNS text LANGUAGE sql AS $$
  INSERT INTO dbt.vars (name, val) VALUES (p_name, p_val) ON CONFLICT (name) DO UPDATE SET val = EXCLUDED.val RETURNING val
$$;
CREATE OR REPLACE FUNCTION dbt.set(p_name text, p_val uuid) RETURNS uuid LANGUAGE sql AS $$
  SELECT dbt.set(p_name, p_val::text)::uuid
$$;
CREATE OR REPLACE FUNCTION dbt.set(p_name text, p_val jsonb) RETURNS jsonb LANGUAGE sql AS $$
  SELECT dbt.set(p_name, p_val::text)::jsonb
$$;
CREATE OR REPLACE FUNCTION dbt.v(p_name text) RETURNS text LANGUAGE plpgsql STABLE AS $$
DECLARE v text;
BEGIN
  SELECT val INTO v FROM dbt.vars WHERE name = p_name;
  IF NOT FOUND THEN RAISE EXCEPTION 'dbt: unknown variable %', p_name; END IF;
  RETURN v;
END $$;
CREATE OR REPLACE FUNCTION dbt.id(p_name text) RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT dbt.v(p_name)::uuid $$;
CREATE OR REPLACE FUNCTION dbt.j(p_name text) RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT dbt.v(p_name)::jsonb $$;

-- Identity switching -------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION dbt.login(p_uid uuid) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', p_uid, 'role', 'authenticated', 'aud', 'authenticated', 'is_anonymous', false)::text, true);
  PERFORM set_config('role', 'authenticated', true);
END $$;
-- Signed-in anonymous session (Supabase anonymous sign-in): role authenticated, is_anonymous true.
CREATE OR REPLACE FUNCTION dbt.login_anonymous(p_uid uuid) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', p_uid, 'role', 'authenticated', 'aud', 'authenticated', 'is_anonymous', true)::text, true);
  PERFORM set_config('role', 'authenticated', true);
END $$;
CREATE OR REPLACE FUNCTION dbt.anon() RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  PERFORM set_config('role', 'anon', true);
END $$;
CREATE OR REPLACE FUNCTION dbt.service() RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
  PERFORM set_config('role', 'service_role', true);
END $$;
CREATE OR REPLACE FUNCTION dbt.logout() RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', '', true);
  PERFORM set_config('role', 'postgres', true);
END $$;

-- Assertions ---------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION dbt.eq(p_actual anycompatible, p_expected anycompatible, p_label text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  IF p_actual IS DISTINCT FROM p_expected THEN
    RAISE EXCEPTION 'FAIL %: expected %, got %', p_label, coalesce(p_expected::text, 'NULL'), coalesce(p_actual::text, 'NULL');
  END IF;
END $$;
CREATE OR REPLACE FUNCTION dbt.ok(p_cond boolean, p_label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF p_cond IS NOT TRUE THEN RAISE EXCEPTION 'FAIL %', p_label; END IF;
END $$;
-- Runs p_sql (as the current role) and requires an error whose message contains p_code.
CREATE OR REPLACE FUNCTION dbt.expect_error(p_sql text, p_code text, p_label text DEFAULT NULL) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  BEGIN
    EXECUTE p_sql;
  EXCEPTION WHEN OTHERS THEN
    IF position(p_code IN SQLERRM) > 0 THEN RETURN; END IF;
    RAISE EXCEPTION 'FAIL %: expected error %, got: %', coalesce(p_label, p_sql), p_code, SQLERRM;
  END;
  RAISE EXCEPTION 'FAIL %: expected error %, but the call succeeded', coalesce(p_label, p_sql), p_code;
END $$;

-- Calendar (Istanbul) ------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION dbt.day(p_offset int DEFAULT 0) RETURNS date LANGUAGE sql STABLE AS $$
  SELECT (now() AT TIME ZONE 'Europe/Istanbul')::date + p_offset
$$;
CREATE OR REPLACE FUNCTION dbt.at(p_date date, p_time text) RETURNS timestamptz LANGUAGE sql STABLE AS $$
  SELECT (p_date + p_time::time) AT TIME ZONE 'Europe/Istanbul'
$$;

-- Seeding (as postgres) ----------------------------------------------------------------------------------
-- Accounts as GoTrue's sign-up writes them: the repo's on_auth_user_created trigger creates the profile and
-- derives the role from user_metadata.account_type ('business' or customer).
CREATE OR REPLACE FUNCTION dbt.new_user(p_email text, p_name text, p_phone text DEFAULT NULL, p_type text DEFAULT 'customer')
RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE v_id uuid := gen_random_uuid();
BEGIN
  INSERT INTO auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, is_anonymous)
  VALUES ('00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', p_email, now(),
          '{"provider":"email","providers":["email"]}',
          jsonb_build_object('account_type', p_type, 'full_name', p_name, 'phone', p_phone, 'gender', 'unspecified'), false);
  RETURN v_id;
END $$;
CREATE OR REPLACE FUNCTION dbt.make_admin(p_uid uuid) RETURNS uuid LANGUAGE sql AS $$
  UPDATE public.profiles SET role = 'admin' WHERE id = p_uid RETURNING id
$$;

-- Approved business, open every day 08:00-22:00 (keeps tests independent of the time of day).
CREATE OR REPLACE FUNCTION dbt.new_business(p_owner uuid, p_name text, p_deposit_type text DEFAULT 'percentage',
  p_deposit_value numeric DEFAULT 0, p_auto_confirm boolean DEFAULT true) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE v_id uuid; v_cat uuid;
BEGIN
  SELECT id INTO v_cat FROM public.categories ORDER BY sort_order, slug LIMIT 1;
  INSERT INTO public.businesses (owner_id, category_id, name, slug, status, deposit_type, deposit_value, auto_confirm, address, district, phone, email)
  VALUES (p_owner, v_cat, p_name, 'dbt-' || substr(md5(random()::text), 1, 12), 'approved', p_deposit_type, p_deposit_value,
          p_auto_confirm, 'Test Sokak No:1', 'Alsancak', '0232 000 00 00', 'salon@test.invalid')
  RETURNING id INTO v_id;
  INSERT INTO public.working_hours (business_id, weekday, is_closed, open_time, close_time)
  SELECT v_id, d, false, '08:00', '22:00' FROM generate_series(1, 7) d;
  RETURN v_id;
END $$;
CREATE OR REPLACE FUNCTION dbt.new_service(p_business uuid, p_name text, p_price numeric, p_minutes int) RETURNS uuid
LANGUAGE sql AS $$
  INSERT INTO public.services (business_id, name, price, duration_minutes) VALUES (p_business, p_name, p_price, p_minutes) RETURNING id
$$;
CREATE OR REPLACE FUNCTION dbt.new_employee(p_business uuid, p_name text, p_services uuid[]) RETURNS uuid
LANGUAGE plpgsql AS $$
DECLARE v_id uuid;
BEGIN
  INSERT INTO public.employees (business_id, full_name) VALUES (p_business, p_name) RETURNING id INTO v_id;
  INSERT INTO public.employee_services (employee_id, service_id) SELECT v_id, s FROM unnest(p_services) s;
  RETURN v_id;
END $$;
CREATE OR REPLACE FUNCTION dbt.settings(p_mode text DEFAULT 'test', p_provider text DEFAULT 'iyzico', p_paytr_test boolean DEFAULT true)
RETURNS void LANGUAGE sql AS $$
  UPDATE public.platform_settings SET payment_mode = p_mode, payment_provider = p_provider, paytr_test_mode = p_paytr_test,
    commission_rate = 10, min_lead_minutes = 60, slot_interval_minutes = 30, max_booking_days = 60, pending_payment_minutes = 15
  WHERE id = 1
$$;
-- "Time travel" as the harness does: a booking made for the future is moved to another start (e.g. the past).
CREATE OR REPLACE FUNCTION dbt.move(p_appt uuid, p_starts timestamptz) RETURNS void LANGUAGE sql AS $$
  UPDATE public.appointments SET starts_at = p_starts, ends_at = p_starts + make_interval(mins => duration_minutes) WHERE id = p_appt
$$;
