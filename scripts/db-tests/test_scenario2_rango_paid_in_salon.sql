-- 2. A Rango booking paid at the salon. Zero-deposit booking completed, 1000 TL card collection:
--    rango_in_salon 1000, rango_collected 1000, business_collected 0. A retry with the same request key returns the
--    same entry (totals unchanged); the same key with another amount is refused (VEYRA_INVALID_INPUT); a second
--    collection above the open amount is refused (VEYRA_AMOUNT_ABOVE_DUE). A test-mode deposit moves no money, so the
--    full price stays due at the salon.
SET client_min_messages = warning;
BEGIN;
SELECT dbt.settings('test');
SELECT dbt.set('cus', dbt.new_user('cus@s2.test', 'Ayla Kaya', '+905301234567'));
SELECT dbt.set('cus2', dbt.new_user('cus2@s2.test', 'Burak Şen', '+905307654321'));
SELECT dbt.set('own', dbt.new_user('own@s2.test', 'Selin Aydın', '+905324445500', 'business'));
SELECT dbt.set('own2', dbt.new_user('own2@s2.test', 'Kerem Usta', '+905324445511', 'business'));
SELECT dbt.set('biz', dbt.new_business(dbt.id('own'), 'Kapora Yok Salon'));
SELECT dbt.set('svc', dbt.new_service(dbt.id('biz'), 'Boya', 1000, 90));
SELECT dbt.set('emp', dbt.new_employee(dbt.id('biz'), 'Ayşe Koç', ARRAY[dbt.id('svc')]));
SELECT dbt.set('biz2', dbt.new_business(dbt.id('own2'), 'Test Kaporalı Salon', 'fixed', 200));
SELECT dbt.set('svc2', dbt.new_service(dbt.id('biz2'), 'Boya', 1000, 90));
SELECT dbt.set('emp2', dbt.new_employee(dbt.id('biz2'), 'Usta', ARRAY[dbt.id('svc2')]));

SELECT dbt.login(dbt.id('cus'));
SELECT dbt.set('a', public.create_appointment(dbt.id('svc'), dbt.id('emp'), dbt.at(dbt.day(1), '10:00'), ''));
SELECT dbt.logout();
SELECT dbt.move(dbt.id('a'), dbt.at(dbt.day(-1), '10:00'));
SELECT dbt.login(dbt.id('own'));
SELECT public.business_update_appointment(dbt.id('a'), 'complete');
SELECT dbt.set('x0', public.business_appointment_extras(dbt.id('biz'), ARRAY[dbt.id('a')]) -> dbt.v('a'));
SELECT dbt.ok((SELECT x ->> 'collection_status' = 'awaiting' AND (x ->> 'due_at_business')::numeric = 1000
                      AND x ->> 'deposit_state' = 'none' AND (x ->> 'price_due')::numeric = 1000 FROM (SELECT dbt.j('x0') x) q),
  'before: awaiting 1000 at the salon');

SELECT dbt.set('k', gen_random_uuid());
SELECT dbt.set('c1', public.business_record_collection(dbt.id('a'), 1000, 'card', dbt.id('k')));
SELECT dbt.set('led1', public.business_ledger(dbt.id('biz'), dbt.day(0), dbt.day(0)));
SELECT dbt.eq((dbt.j('led1') -> 'summary' ->> 'rango_in_salon')::numeric, 1000, 'rango_in_salon 1000');
SELECT dbt.eq((dbt.j('led1') -> 'summary' ->> 'rango_collected')::numeric, 1000, 'rango_collected 1000');
SELECT dbt.eq((dbt.j('led1') -> 'summary' ->> 'business_collected')::numeric, 0, 'business_collected 0');
SELECT dbt.eq((dbt.j('led1') -> 'summary' ->> 'net')::numeric, 1000, 'net 1000');
SELECT dbt.eq((dbt.j('led1') -> 'summary' ->> 'awaiting_count')::int, 0, 'nothing awaiting any more');

-- Retry (lost response): same key, same amount -> same entry, nothing added.
SELECT dbt.eq(public.business_record_collection(dbt.id('a'), 1000, 'card', dbt.id('k')), dbt.id('c1'), 'same key -> same id');
SELECT dbt.eq(public.business_ledger(dbt.id('biz'), dbt.day(0), dbt.day(0)) -> 'summary', dbt.j('led1') -> 'summary', 'totals unchanged');
-- Same key, other amount: refused rather than reporting the first result.
SELECT dbt.expect_error(format('SELECT public.business_record_collection(%L, 900, %L, %L)', dbt.id('a'), 'card', dbt.id('k')),
  'VEYRA_INVALID_INPUT', 'same key, different amount');
-- A second collection with a new key: nothing is open any more.
SELECT dbt.expect_error(format('SELECT public.business_record_collection(%L, 50, %L, %L)', dbt.id('a'), 'cash', gen_random_uuid()),
  'VEYRA_AMOUNT_ABOVE_DUE', 'second collection above the open amount');
SELECT dbt.eq((SELECT count(*) FROM business_ledger_entries WHERE appointment_id = dbt.id('a')), 1::bigint, 'exactly one collection');
SELECT dbt.set('x1', public.business_appointment_extras(dbt.id('biz'), ARRAY[dbt.id('a')]) -> dbt.v('a'));
SELECT dbt.ok((SELECT x ->> 'collection_status' = 'paid' AND (x ->> 'due_at_business')::numeric = 0 AND (x ->> 'collected_net')::numeric = 1000
                      AND x ->> 'last_collection_method' = 'card' AND jsonb_array_length(x -> 'collections') = 1
                      FROM (SELECT dbt.j('x1') x) q), 'after: paid by card');
-- Tip / extra payment: only with the explicit confirmation.
SELECT dbt.set('c2', public.business_record_collection(dbt.id('a'), 50, 'cash', gen_random_uuid(), NULL, true));
SELECT dbt.eq((public.business_ledger(dbt.id('biz'), dbt.day(0), dbt.day(0)) -> 'summary' ->> 'rango_in_salon')::numeric, 1050,
  'confirmed extra payment counted');
SELECT public.business_void_ledger_entry(dbt.id('c2'), 'yanlış');
SELECT public.business_void_ledger_entry(dbt.id('c2'), 'yanlış');  -- idempotent
SELECT dbt.eq((public.business_ledger(dbt.id('biz'), dbt.day(0), dbt.day(0)) -> 'summary' ->> 'rango_in_salon')::numeric, 1000,
  'voided entry no longer counted');
-- Input checks.
SELECT dbt.expect_error(format('SELECT public.business_record_collection(%L, 10, %L, NULL)', dbt.id('a'), 'cash'), 'VEYRA_INVALID_INPUT', 'key is mandatory');
SELECT dbt.expect_error(format('SELECT public.business_record_collection(%L, 10, %L, %L, NULL, true)', dbt.id('a'), 'crypto', gen_random_uuid()),
  'VEYRA_INVALID_INPUT', 'unknown method');
SELECT dbt.expect_error(format('SELECT public.business_record_collection(%L, 10, %L, %L, %L, true)', dbt.id('a'), 'cash', gen_random_uuid(), dbt.day(1)),
  'VEYRA_INVALID_INPUT', 'future date');
SELECT dbt.expect_error(format('SELECT public.business_record_collection(%L, 10, %L, %L, %L, true)', dbt.id('a'), 'cash', gen_random_uuid(), dbt.day(-5)),
  'VEYRA_INVALID_INPUT', 'date before the appointment existed');
SELECT dbt.logout();

-- Test-mode deposit (TEST-...): no money moved, the full price is due at the salon.
SELECT dbt.login(dbt.id('cus2'));
SELECT dbt.set('t', public.create_appointment(dbt.id('svc2'), dbt.id('emp2'), dbt.at(dbt.day(1), '12:00'), ''));
SELECT public.pay_deposit(dbt.id('t'), '4242', 'Test');
SELECT dbt.logout();
SELECT dbt.move(dbt.id('t'), dbt.at(dbt.day(-1), '12:00'));
SELECT dbt.login(dbt.id('own2'));
SELECT public.business_update_appointment(dbt.id('t'), 'complete');
SELECT dbt.set('xt', public.business_appointment_extras(dbt.id('biz2'), ARRAY[dbt.id('t')]) -> dbt.v('t'));
SELECT dbt.ok((SELECT x ->> 'deposit_state' = 'test' AND (x ->> 'deposit_amount_real')::numeric = 0
                      AND (x ->> 'price_due')::numeric = 1000 AND (x ->> 'due_at_business')::numeric = 1000
                      FROM (SELECT dbt.j('xt') x) q), 'test deposit: not real, full price due');
SELECT public.business_record_collection(dbt.id('t'), 400, 'cash', gen_random_uuid());
SELECT public.business_record_collection(dbt.id('t'), 600, 'card', gen_random_uuid());
SELECT dbt.set('xt2', public.business_appointment_extras(dbt.id('biz2'), ARRAY[dbt.id('t')]) -> dbt.v('t'));
SELECT dbt.ok((SELECT x ->> 'collection_status' = 'paid' AND jsonb_array_length(x -> 'collections') = 2 FROM (SELECT dbt.j('xt2') x) q),
  'split payment: two collections, paid');
SELECT dbt.set('led2', public.business_ledger(dbt.id('biz2'), dbt.day(-1), dbt.day(0)));
SELECT dbt.eq((dbt.j('led2') -> 'summary' ->> 'rango_in_salon')::numeric, 1000, 'split collections summed');
SELECT dbt.eq((dbt.j('led2') -> 'summary' ->> 'test_deposits_ignored')::numeric, 200, 'test deposit reported as ignored');
SELECT dbt.eq((dbt.j('led2') -> 'summary' ->> 'rango_transfers_gross')::numeric, 0, 'test deposit never becomes a transfer');
SELECT dbt.eq((dbt.j('led2') -> 'summary' ->> 'pending_transfer_amount')::numeric, 0, 'nothing expected from Rango');
SELECT dbt.logout();

-- Request keys only cover retries: a write drops its business's keys older than 30 days (not newer ones, not
-- another business's).
INSERT INTO private.request_keys (scope, key, kind, params_hash, result_id, created_at) VALUES
  (dbt.id('biz'), '00000000-0000-4000-8000-000000000031', 'expense', 'x', gen_random_uuid(), now() - interval '31 days'),
  (dbt.id('biz'), '00000000-0000-4000-8000-000000000029', 'expense', 'x', gen_random_uuid(), now() - interval '29 days'),
  (dbt.id('biz2'), '00000000-0000-4000-8000-000000000031', 'expense', 'x', gen_random_uuid(), now() - interval '31 days');
SELECT dbt.login(dbt.id('own'));
SELECT public.business_add_expense(dbt.id('biz'), 10, dbt.day(0), 'other', gen_random_uuid());
SELECT dbt.logout();
SELECT dbt.eq((SELECT string_agg(right(key::text, 2), ',' ORDER BY key) FROM private.request_keys
               WHERE scope = dbt.id('biz') AND key::text LIKE '00000000-0000-4000-8000-0000000000%'), '29', 'old key purged, recent one kept');
SELECT dbt.ok(EXISTS (SELECT 1 FROM private.request_keys WHERE scope = dbt.id('biz2') AND key = '00000000-0000-4000-8000-000000000031'),
  'another business''s keys untouched');
ROLLBACK;
