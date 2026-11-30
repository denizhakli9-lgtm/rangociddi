-- 8. Backfill of rows that existed before the migrations (legacy_seed.sql) and Istanbul date boundaries.
--    Legacy rows: source 'rango' when the booking flow's deposit row exists, otherwise 'unknown'; every customer
--    got a card and every row is linked; old completed visits without a collection are 'not_tracked' (never
--    "Ödeme bekliyor"); unknown_collected stays out of the channel totals but is in net.
--    Dates: an event at 00:30 Istanbul on the 1st belongs to that month (it is still the previous day in UTC);
--    a week starts on Monday 00:00 Istanbul.
SET client_min_messages = warning;
BEGIN;
SELECT dbt.set('own', 'aaaaaaaa-0000-4000-8000-000000000001');
SELECT dbt.set('ece', 'aaaaaaaa-0000-4000-8000-000000000002');
SELECT dbt.set('can', 'aaaaaaaa-0000-4000-8000-000000000003');
SELECT dbt.set('biz', 'bbbbbbbb-0000-4000-8000-000000000001');
SELECT dbt.set('a1', 'eeeeeeee-0000-4000-8000-0000000000a1');
SELECT dbt.set('a2', 'eeeeeeee-0000-4000-8000-0000000000a2');
SELECT dbt.set('a3', 'eeeeeeee-0000-4000-8000-0000000000a3');
SELECT dbt.set('a4', 'eeeeeeee-0000-4000-8000-0000000000a4');

-- Backfill ----------------------------------------------------------------------------------------------------
SELECT dbt.eq((SELECT string_agg(source, ',' ORDER BY id) FROM appointments WHERE business_id = dbt.id('biz')),
  'rango,unknown,rango,rango', 'sources: deposit row -> rango, none -> unknown');
SELECT dbt.eq((SELECT count(*) FROM business_customers WHERE business_id = dbt.id('biz')), 2::bigint, 'one card per customer');
SELECT dbt.ok((SELECT bool_and(c.profile_id = a.customer_id AND c.business_id = a.business_id)
               FROM appointments a JOIN business_customers c ON c.id = a.business_customer_id WHERE a.business_id = dbt.id('biz'))
              AND NOT EXISTS (SELECT 1 FROM appointments WHERE business_id = dbt.id('biz') AND business_customer_id IS NULL),
  'every legacy row linked to its customer''s card');
SELECT dbt.ok((SELECT tracking_since <= now() FROM private.ledger_settings WHERE id = 1), 'tracking started at migration time');
SELECT dbt.ok(EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'appointments_source_immutable' AND NOT tgisinternal
                      AND tgenabled = 'O'), 'source trigger present and enabled');
SELECT dbt.ok((SELECT bool_and(tgenabled = 'O') FROM pg_trigger WHERE tgrelid = 'public.appointments'::regclass AND NOT tgisinternal),
  'no appointment trigger left disabled');
SELECT dbt.expect_error(format('UPDATE appointments SET source = %L WHERE id = %L', 'rango', dbt.id('a2')), 'VEYRA_INVALID_STATE',
  'legacy source cannot be rewritten');

SELECT dbt.login(dbt.id('own'));
SELECT dbt.set('ex', public.business_appointment_extras(dbt.id('biz'), ARRAY[dbt.id('a1'), dbt.id('a2'), dbt.id('a3'), dbt.id('a4')]));
SELECT dbt.eq(dbt.j('ex') -> dbt.v('a1') ->> 'collection_status', 'not_tracked', 'old Rango visit: Kayıt yok');
SELECT dbt.eq(dbt.j('ex') -> dbt.v('a2') ->> 'collection_status', 'not_tracked', 'old unknown visit: Kayıt yok');
SELECT dbt.eq(dbt.j('ex') -> dbt.v('a2') ->> 'source', 'unknown', 'extras: unknown source');
SELECT dbt.eq(dbt.j('ex') -> dbt.v('a3') ->> 'collection_status', 'not_due', 'upcoming legacy booking: not due yet');
SELECT dbt.eq(dbt.j('ex') -> dbt.v('a1') ->> 'customer_name', 'Ece Eski', 'legacy customer still named (real booking)');
SELECT dbt.set('l1', public.business_ledger(dbt.id('biz'), dbt.day(-30), dbt.day(0)));
SELECT dbt.ok((SELECT (s ->> 'awaiting_count')::int = 0 AND (s ->> 'awaiting_older_count')::int = 0 FROM (SELECT dbt.j('l1') -> 'summary' s) q),
  'legacy visits never counted as Ödeme bekliyor');
SELECT dbt.eq(jsonb_array_length(dbt.j('l1') -> 'pending'), 0, 'no pending rows for legacy visits');
SELECT dbt.eq(jsonb_array_length(public.business_customer_list(dbt.id('biz'))), 2, 'both legacy customers listed');

-- They can still be recorded by hand; unknown money stays out of the channel totals.
SELECT dbt.set('c2', public.business_record_collection(dbt.id('a2'), 400, 'cash', gen_random_uuid()));
SELECT dbt.set('c1', public.business_record_collection(dbt.id('a1'), 300, 'card', gen_random_uuid()));
SELECT dbt.eq((SELECT entry_date FROM business_ledger_entries WHERE id = dbt.id('c2')), dbt.day(0), 'default date = Istanbul today');
SELECT dbt.set('l2', public.business_ledger(dbt.id('biz'), dbt.day(0), dbt.day(0)));
SELECT dbt.ok((SELECT (s ->> 'unknown_collected')::numeric = 400 AND (s ->> 'business_collected')::numeric = 0
                      AND (s ->> 'rango_in_salon')::numeric = 300 AND (s ->> 'rango_collected')::numeric = 300
                      AND (s ->> 'net')::numeric = 700 FROM (SELECT dbt.j('l2') -> 'summary' s) q),
  'unknown_collected 400 out of channel totals, in net');
SELECT dbt.ok((SELECT bool_or(x ->> 'source' = 'unknown' AND (x ->> 'amount')::numeric = 400) FROM jsonb_array_elements(dbt.j('l2') -> 'cash') x),
  'unknown row in the cash list');
SELECT dbt.eq(public.business_appointment_extras(dbt.id('biz'), ARRAY[dbt.id('a2')]) -> dbt.v('a2') ->> 'collection_status', 'partly_paid',
  '400 of 500 recorded');
SELECT dbt.logout();

-- A legacy booking whose visit happens after tracking started is tracked (here tracking started 2 hours ago):
-- while the visit is in progress nothing is owed yet; once it has ended it is "Ödeme bekliyor".
SELECT dbt.set('ts0', (SELECT tracking_since::text FROM private.ledger_settings WHERE id = 1));
UPDATE private.ledger_settings SET tracking_since = now() - interval '2 hours';
SELECT dbt.move(dbt.id('a3'), date_trunc('minute', now()) - interval '30 minutes');
SELECT dbt.login(dbt.id('own'));
SELECT dbt.eq(public.business_appointment_extras(dbt.id('biz'), ARRAY[dbt.id('a3')]) -> dbt.v('a3') ->> 'collection_status', 'not_due',
  'confirmed visit still in progress: not due yet');
SELECT dbt.eq((SELECT (s ->> 'awaiting_count')::int + (s ->> 'awaiting_older_count')::int
               FROM (SELECT public.business_ledger(dbt.id('biz'), dbt.day(-1), dbt.day(0)) -> 'summary' s) q), 0,
  'in-progress visit not counted as Ödeme bekliyor');
SELECT dbt.logout();
SELECT dbt.move(dbt.id('a3'), date_trunc('minute', now()) - interval '60 minutes');
SELECT dbt.login(dbt.id('own'));
SELECT dbt.eq(public.business_appointment_extras(dbt.id('biz'), ARRAY[dbt.id('a3')]) -> dbt.v('a3') ->> 'collection_status', 'awaiting',
  'legacy booking visited (and ended) after the start of tracking: awaiting');
SELECT dbt.eq((SELECT (s ->> 'awaiting_count')::int + (s ->> 'awaiting_older_count')::int
               FROM (SELECT public.business_ledger(dbt.id('biz'), dbt.day(-1), dbt.day(0)) -> 'summary' s) q), 1,
  'ended visit counted');
SELECT dbt.logout();
UPDATE private.ledger_settings SET tracking_since = dbt.v('ts0')::timestamptz;

-- Istanbul boundaries -----------------------------------------------------------------------------------------
SELECT dbt.set('pm', (date_trunc('month', dbt.day(0)) - interval '1 month')::date::text);   -- 1st of last month
SELECT dbt.set('ppm', (date_trunc('month', dbt.day(0)) - interval '2 months')::date::text); -- 1st of the month before
SELECT dbt.set('t0030', dbt.at(dbt.v('pm')::date, '00:30')::text);
SELECT dbt.eq(private.ist_date(dbt.v('t0030')::timestamptz), dbt.v('pm')::date, 'ist_date: 00:30 on the 1st is the 1st');
SELECT dbt.eq((dbt.v('t0030')::timestamptz AT TIME ZONE 'UTC')::date, dbt.v('pm')::date - 1, '(in UTC it is still the previous day)');

SELECT dbt.set('ownx', dbt.new_user('ownx@s8.test', 'Sınır Sahip', '+905320000081', 'business'));
SELECT dbt.set('bx', dbt.new_business(dbt.id('ownx'), 'Sınır Salon', 'fixed', 100));
SELECT dbt.set('sx', dbt.new_service(dbt.id('bx'), 'Kesim', 500, 60));
SELECT dbt.set('ex1', dbt.new_employee(dbt.id('bx'), 'Usta', ARRAY[dbt.id('sx')]));
SELECT dbt.set('cx', dbt.new_user('cx@s8.test', 'Sınır Müşteri', '+905321230088'));
SELECT dbt.settings('test');
-- A visit at 00:30 on the 1st (completed, nothing recorded) and a test deposit paid at that moment.
SELECT dbt.login(dbt.id('ownx'));
SELECT dbt.set('mx', public.business_create_appointment(dbt.id('bx'), dbt.id('sx'), dbt.id('ex1'), dbt.at(dbt.day(1), '10:00'),
  gen_random_uuid(), NULL, 'Gece Müşterisi'));
SELECT dbt.login(dbt.id('cx'));
SELECT dbt.set('rx', public.create_appointment(dbt.id('sx'), dbt.id('ex1'), dbt.at(dbt.day(1), '12:00'), ''));
SELECT public.pay_deposit(dbt.id('rx'), '4242', 'Test');
SELECT dbt.logout();
UPDATE appointments SET status = 'completed' WHERE id = dbt.id('mx');
SELECT dbt.move(dbt.id('mx'), dbt.v('t0030')::timestamptz);
UPDATE payments SET paid_at = dbt.v('t0030')::timestamptz WHERE appointment_id = dbt.id('rx');
SELECT dbt.login(dbt.id('ownx'));
SELECT dbt.set('lm', public.business_ledger(dbt.id('bx'), dbt.v('pm')::date, (dbt.v('pm')::date + interval '1 month')::date - 1));
SELECT dbt.set('lp', public.business_ledger(dbt.id('bx'), dbt.v('ppm')::date, dbt.v('pm')::date - 1));
SELECT dbt.ok((SELECT (s ->> 'awaiting_count')::int = 1 AND (s ->> 'test_deposits_ignored')::numeric = 100 FROM (SELECT dbt.j('lm') -> 'summary' s) q),
  'month of the 1st: the 00:30 visit and deposit are in it');
SELECT dbt.ok((SELECT (s ->> 'awaiting_count')::int = 0 AND (s ->> 'awaiting_older_count')::int = 0
                      AND (s ->> 'test_deposits_ignored')::numeric = 0 FROM (SELECT dbt.j('lp') -> 'summary' s) q),
  'previous month: not in it');
-- An expense dated the 1st belongs to that month.
SELECT public.business_add_expense(dbt.id('bx'), 120, dbt.v('pm')::date, 'supplies', gen_random_uuid());
SELECT dbt.eq((public.business_ledger(dbt.id('bx'), dbt.v('pm')::date, (dbt.v('pm')::date + interval '1 month')::date - 1)
               -> 'summary' ->> 'expenses')::numeric, 120, 'expense of the 1st in its month');
SELECT dbt.eq((public.business_ledger(dbt.id('bx'), dbt.v('ppm')::date, dbt.v('pm')::date - 1) -> 'summary' ->> 'expenses')::numeric, 0,
  'not in the previous month');
-- In the current month the visit is "older" (before the period), still listed as pending.
SELECT dbt.set('lc', public.business_ledger(dbt.id('bx'), date_trunc('month', dbt.day(0))::date, dbt.day(0)));
SELECT dbt.ok((SELECT (s ->> 'awaiting_count')::int = 0 AND (s ->> 'awaiting_older_count')::int = 1
                      AND (s ->> 'awaiting_older_amount')::numeric = 500 FROM (SELECT dbt.j('lc') -> 'summary' s) q),
  'this month: counted as earlier days');
SELECT dbt.ok((SELECT bool_or(x ->> 'appointment_id' = dbt.v('mx') AND x ->> 'kind' = 'awaiting' AND (x ->> 'date')::date = dbt.v('pm')::date)
               FROM jsonb_array_elements(dbt.j('lc') -> 'pending') x), 'pending row dated the 1st (Istanbul)');
SELECT dbt.logout();

-- Week boundary: Monday 00:30 Istanbul (Sunday 21:30 UTC) belongs to the week starting that Monday.
SELECT dbt.set('mon', (dbt.day(0) - extract(isodow FROM dbt.day(0))::int + 1 - 7)::text);   -- Monday of last week
SELECT dbt.set('owny', dbt.new_user('owny@s8.test', 'Hafta Sahip', '+905320000082', 'business'));
SELECT dbt.set('by', dbt.new_business(dbt.id('owny'), 'Hafta Salon'));
SELECT dbt.set('sy', dbt.new_service(dbt.id('by'), 'Kesim', 450, 30));
SELECT dbt.set('ey', dbt.new_employee(dbt.id('by'), 'Usta', ARRAY[dbt.id('sy')]));
SELECT dbt.login(dbt.id('owny'));
SELECT dbt.set('my', public.business_create_appointment(dbt.id('by'), dbt.id('sy'), dbt.id('ey'), dbt.at(dbt.day(1), '10:00'),
  gen_random_uuid(), NULL, 'Pazartesi Müşterisi'));
SELECT dbt.logout();
UPDATE appointments SET status = 'completed' WHERE id = dbt.id('my');
SELECT dbt.move(dbt.id('my'), dbt.at(dbt.v('mon')::date, '00:30'));
SELECT dbt.eq(extract(isodow FROM (dbt.at(dbt.v('mon')::date, '00:30') AT TIME ZONE 'UTC'))::int, 7, '(in UTC it is still Sunday)');
SELECT dbt.login(dbt.id('owny'));
SELECT dbt.eq((public.business_ledger(dbt.id('by'), dbt.v('mon')::date, dbt.v('mon')::date + 6) -> 'summary' ->> 'awaiting_count')::int, 1,
  'Monday 00:30: in the week starting that Monday');
SELECT dbt.eq((public.business_ledger(dbt.id('by'), dbt.v('mon')::date - 7, dbt.v('mon')::date - 1) -> 'summary' ->> 'awaiting_count')::int, 0,
  'not in the week before');
SELECT public.business_record_collection(dbt.id('my'), 450, 'cash', gen_random_uuid(), dbt.v('mon')::date);
SELECT dbt.eq((public.business_ledger(dbt.id('by'), dbt.v('mon')::date, dbt.v('mon')::date + 6) -> 'summary' ->> 'business_collected')::numeric,
  450, 'collection dated Monday in that week');
SELECT dbt.eq((public.business_ledger(dbt.id('by'), dbt.v('mon')::date - 7, dbt.v('mon')::date - 1) -> 'summary' ->> 'business_collected')::numeric,
  0, 'and not in the week before');
SELECT dbt.expect_error(format('SELECT public.business_ledger(%L, %L, %L)', dbt.id('by'), dbt.day(0), dbt.day(-1)), 'VEYRA_INVALID_INPUT', 'from > to');
SELECT dbt.expect_error(format('SELECT public.business_ledger(%L, %L, %L)', dbt.id('by'), dbt.day(-401), dbt.day(0)), 'VEYRA_INVALID_INPUT', 'span > 400 days');
SELECT dbt.logout();
ROLLBACK;
