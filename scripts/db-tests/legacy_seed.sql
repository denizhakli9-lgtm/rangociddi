-- Data that exists before 20261129120000_business_appointments_and_customers.sql, for the backfill test
-- (test_legacy_and_dates.sql). run.sh applies it right before the first migration >= 20261129120000, as postgres,
-- the way rows written by the old booking functions look:
--   eeee...a1  Rango booking (deposit row present), completed 10 days ago   -> source 'rango', not_tracked
--   eeee...a2  completed 5 days ago, no payments row                        -> source 'unknown', not_tracked
--   eeee...a3  Rango booking (deposit row present), confirmed, in 3 days     -> source 'rango'
--   eeee...a4  Rango booking, cancelled by the customer before the start     -> source 'rango'
-- Fixed ids so the test can find them; it never changes them outside its own rolled-back transaction.
SET client_min_messages = warning;

INSERT INTO auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_user_meta_data, is_anonymous) VALUES
  ('00000000-0000-0000-0000-000000000000', 'aaaaaaaa-0000-4000-8000-000000000001', 'authenticated', 'authenticated',
   'legacy-owner@db.test', now() - interval '60 days',
   '{"account_type":"business","full_name":"Eski Salon Sahibi","phone":"+905320000099"}', false),
  ('00000000-0000-0000-0000-000000000000', 'aaaaaaaa-0000-4000-8000-000000000002', 'authenticated', 'authenticated',
   'legacy-ece@db.test', now() - interval '60 days',
   '{"account_type":"customer","full_name":"Ece Eski","phone":"+905321230001"}', false),
  ('00000000-0000-0000-0000-000000000000', 'aaaaaaaa-0000-4000-8000-000000000003', 'authenticated', 'authenticated',
   'legacy-can@db.test', now() - interval '60 days',
   '{"account_type":"customer","full_name":"Can Eski","phone":"+905321230002"}', false);

INSERT INTO public.businesses (id, owner_id, category_id, name, slug, status, deposit_type, deposit_value)
SELECT 'bbbbbbbb-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000001', c.id, 'Eski Salon', 'eski-salon-dbtest',
       'approved', 'percentage', 0
FROM public.categories c ORDER BY c.sort_order, c.slug LIMIT 1;
INSERT INTO public.working_hours (business_id, weekday, open_time, close_time)
SELECT 'bbbbbbbb-0000-4000-8000-000000000001', d, '08:00', '22:00' FROM generate_series(1, 7) d;
INSERT INTO public.services (id, business_id, name, price, duration_minutes)
VALUES ('cccccccc-0000-4000-8000-000000000001', 'bbbbbbbb-0000-4000-8000-000000000001', 'Eski Kesim', 500, 60);
INSERT INTO public.employees (id, business_id, full_name)
VALUES ('dddddddd-0000-4000-8000-000000000001', 'bbbbbbbb-0000-4000-8000-000000000001', 'Eski Usta');
INSERT INTO public.employee_services (employee_id, service_id)
VALUES ('dddddddd-0000-4000-8000-000000000001', 'cccccccc-0000-4000-8000-000000000001');

INSERT INTO public.appointments (id, customer_id, business_id, service_id, employee_id, starts_at, ends_at, status,
  service_name, employee_name, duration_minutes, total_price, deposit_amount, remaining_amount, created_at, approved_at,
  cancelled_by, cancelled_at)
SELECT v.id, v.customer, 'bbbbbbbb-0000-4000-8000-000000000001', 'cccccccc-0000-4000-8000-000000000001',
       'dddddddd-0000-4000-8000-000000000001', v.starts, v.starts + interval '60 minutes', v.status,
       'Eski Kesim', 'Eski Usta', 60, 500, 0, 500, v.created, v.created, v.cby, v.cat
FROM (VALUES
  ('eeeeeeee-0000-4000-8000-0000000000a1'::uuid, 'aaaaaaaa-0000-4000-8000-000000000002'::uuid,
   date_trunc('hour', now()) - interval '10 days', 'completed', now() - interval '12 days', NULL::text, NULL::timestamptz),
  ('eeeeeeee-0000-4000-8000-0000000000a2', 'aaaaaaaa-0000-4000-8000-000000000003',
   date_trunc('hour', now()) - interval '5 days', 'completed', now() - interval '6 days', NULL, NULL),
  ('eeeeeeee-0000-4000-8000-0000000000a3', 'aaaaaaaa-0000-4000-8000-000000000002',
   date_trunc('hour', now()) + interval '3 days', 'confirmed', now() - interval '2 days', NULL, NULL),
  ('eeeeeeee-0000-4000-8000-0000000000a4', 'aaaaaaaa-0000-4000-8000-000000000003',
   date_trunc('hour', now()) + interval '4 days', 'cancelled', now() - interval '2 days', 'customer', now() - interval '1 day')
) AS v(id, customer, starts, status, created, cby, cat);

-- The old booking flow wrote the deposit row in the same transaction (zero deposit: a paid 0 TL row).
INSERT INTO public.payments (appointment_id, customer_id, business_id, amount, status, provider, paid_at, created_at)
SELECT a.id, a.customer_id, a.business_id, 0, 'paid', 'iyzico', a.created_at, a.created_at
FROM public.appointments a
WHERE a.id IN ('eeeeeeee-0000-4000-8000-0000000000a1', 'eeeeeeee-0000-4000-8000-0000000000a3', 'eeeeeeee-0000-4000-8000-0000000000a4');
