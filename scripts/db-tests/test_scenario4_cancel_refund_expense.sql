-- 4. Prepaid business appointment cancelled, refund recorded, entries voided, an expense; a cancelled Rango booking
--    without a collection creates nothing; the cash rows always sum to summary.net.
SET client_min_messages = warning;
BEGIN;
SELECT dbt.settings('test');
SELECT dbt.set('own', dbt.new_user('own@s4.test', 'Selin Aydın', '+905324445544', 'business'));
SELECT dbt.set('cus', dbt.new_user('cus@s4.test', 'Merve Tan', '+905309998877'));
SELECT dbt.set('biz', dbt.new_business(dbt.id('own'), 'İptal Salon'));
SELECT dbt.set('svc', dbt.new_service(dbt.id('biz'), 'Manikür', 500, 45));
SELECT dbt.set('emp', dbt.new_employee(dbt.id('biz'), 'Elif Uzun', ARRAY[dbt.id('svc')]));

-- Cash rows (non-voided) must always add up to the net figure.
CREATE OR REPLACE FUNCTION pg_temp.cash_matches_net(p_ledger jsonb) RETURNS boolean LANGUAGE sql AS $$
  SELECT coalesce((SELECT sum((x ->> 'amount')::numeric) FROM jsonb_array_elements(p_ledger -> 'cash') x
                   WHERE NOT (x ->> 'voided')::boolean), 0) = (p_ledger -> 'summary' ->> 'net')::numeric
$$;

SELECT dbt.login(dbt.id('own'));
SELECT dbt.set('m', public.business_create_appointment(dbt.id('biz'), dbt.id('svc'), dbt.id('emp'), dbt.at(dbt.day(1), '11:00'),
  gen_random_uuid(), NULL, 'Ön Ödemeli Müşteri', '0555 123 45 67'));
-- Paid in advance (cash), before the visit.
SELECT dbt.set('col', public.business_record_collection(dbt.id('m'), 500, 'cash', gen_random_uuid()));
SELECT dbt.eq(public.business_appointment_extras(dbt.id('biz'), ARRAY[dbt.id('m')]) -> dbt.v('m') ->> 'collection_status', 'paid',
  'prepaid: paid');
-- The salon cancels.
SELECT public.cancel_appointment(dbt.id('m'), '');
SELECT dbt.set('x1', public.business_appointment_extras(dbt.id('biz'), ARRAY[dbt.id('m')]) -> dbt.v('m'));
SELECT dbt.ok((SELECT x ->> 'collection_status' = 'refund_open' AND (x ->> 'due_at_business')::numeric = 0
               FROM (SELECT dbt.j('x1') x) q), 'cancelled with money kept: refund_open, nothing due');
SELECT dbt.set('l1', public.business_ledger(dbt.id('biz'), dbt.day(0), dbt.day(0)));
SELECT dbt.ok((SELECT (s ->> 'business_collected')::numeric = 500 AND (s ->> 'refund_open_count')::int = 1
                      AND (s ->> 'refund_open_amount')::numeric = 500 FROM (SELECT dbt.j('l1') -> 'summary' s) q),
  'still counted until the refund is recorded; refund_open listed');
SELECT dbt.ok((SELECT bool_or(x ->> 'kind' = 'refund_open' AND x ->> 'appointment_id' = dbt.v('m'))
               FROM jsonb_array_elements(dbt.j('l1') -> 'pending') x), 'refund_open pending row opens the appointment');
SELECT dbt.ok(pg_temp.cash_matches_net(dbt.j('l1')), 'cash = net (1)');

-- Refund rules.
SELECT dbt.expect_error(format('SELECT public.business_record_refund(%L, 600, %L, %L)', dbt.id('col'), 'cash', gen_random_uuid()),
  'VEYRA_REFUND_TOO_MUCH', 'refund above the collection');
SELECT dbt.expect_error(format('SELECT public.business_record_refund(%L, 100, %L, %L, %L)', dbt.id('col'), 'cash', gen_random_uuid(), dbt.day(-1)),
  'VEYRA_INVALID_INPUT', 'refund dated before the collection');
SELECT dbt.set('ref', public.business_record_refund(dbt.id('col'), 500, 'cash', gen_random_uuid(), dbt.day(0), 'Nakit iade'));
SELECT dbt.set('x2', public.business_appointment_extras(dbt.id('biz'), ARRAY[dbt.id('m')]) -> dbt.v('m'));
SELECT dbt.ok((SELECT x ->> 'collection_status' = 'refunded' AND (x ->> 'collected_net')::numeric = 0
                      AND (x -> 'collections' -> 0 ->> 'refunded')::numeric = 500 AND NOT (x -> 'collections' -> 0 ->> 'voidable')::boolean
               FROM (SELECT dbt.j('x2') x) q), 'refunded in full');
SELECT dbt.set('l2', public.business_ledger(dbt.id('biz'), dbt.day(0), dbt.day(0)));
SELECT dbt.ok((SELECT (s ->> 'business_collected')::numeric = 0 AND (s ->> 'refund_open_count')::int = 0
               FROM (SELECT dbt.j('l2') -> 'summary' s) q), 'business_collected net 0 after the refund');
SELECT dbt.ok((SELECT bool_or(x ->> 'kind' = 'refund' AND (x ->> 'amount')::numeric = -500 AND x ->> 'status' = 'refunded'
                              AND x ->> 'description' LIKE 'Manikür · Ön Ödemeli Müşteri · Nakit iade')
               FROM jsonb_array_elements(dbt.j('l2') -> 'cash') x), 'refund row: -500 on its own date');
SELECT dbt.ok(pg_temp.cash_matches_net(dbt.j('l2')), 'cash = net (2)');

-- Voids: the collection cannot go while its refund is active; refund first, then the collection.
SELECT dbt.expect_error(format('SELECT public.business_void_ledger_entry(%L)', dbt.id('col')), 'VEYRA_HAS_REFUNDS', 'collection with a refund');
SELECT public.business_void_ledger_entry(dbt.id('ref'), 'yanlış kayıt');
SELECT dbt.eq(public.business_appointment_extras(dbt.id('biz'), ARRAY[dbt.id('m')]) -> dbt.v('m') ->> 'collection_status', 'refund_open',
  'refund voided: refund_open again');
SELECT public.business_void_ledger_entry(dbt.id('col'), 'yanlış kayıt');
SELECT dbt.eq(public.business_appointment_extras(dbt.id('biz'), ARRAY[dbt.id('m')]) -> dbt.v('m') ->> 'collection_status', 'not_due',
  'both voided: nothing left');
SELECT dbt.set('l3', public.business_ledger(dbt.id('biz'), dbt.day(0), dbt.day(0)));
SELECT dbt.ok((SELECT (s ->> 'business_collected')::numeric = 0 AND (s ->> 'net')::numeric = 0 FROM (SELECT dbt.j('l3') -> 'summary' s) q),
  'voided entries not counted');
SELECT dbt.eq((SELECT count(*) FROM jsonb_array_elements(dbt.j('l3') -> 'cash') x WHERE (x ->> 'voided')::boolean
               AND NOT (x ->> 'voidable')::boolean), 2::bigint, 'voided rows listed, not voidable');
SELECT dbt.expect_error(format('SELECT public.business_record_refund(%L, 10, %L, %L)', dbt.id('col'), 'cash', gen_random_uuid()),
  'VEYRA_INVALID_STATE', 'no refund on a voided collection');

-- An expense.
SELECT dbt.set('k', gen_random_uuid());
SELECT dbt.set('exp', public.business_add_expense(dbt.id('biz'), 300, dbt.day(0), 'rent', dbt.id('k'), ''));
SELECT dbt.eq(public.business_add_expense(dbt.id('biz'), 300, dbt.day(0), 'rent', dbt.id('k'), ''), dbt.id('exp'), 'expense retry -> same id');
SELECT dbt.expect_error(format('SELECT public.business_add_expense(%L, 300, %L, %L, NULL)', dbt.id('biz'), dbt.day(0), 'rent'),
  'VEYRA_INVALID_INPUT', 'expense without key');
SELECT dbt.expect_error(format('SELECT public.business_add_expense(%L, 300, %L, %L, %L)', dbt.id('biz'), dbt.day(1), 'rent', gen_random_uuid()),
  'VEYRA_INVALID_INPUT', 'expense in the future');
SELECT dbt.expect_error(format('SELECT public.business_add_expense(%L, 300, %L, %L, %L)', dbt.id('biz'), dbt.day(-371), 'rent', gen_random_uuid()),
  'VEYRA_INVALID_INPUT', 'expense older than 370 days');
SELECT dbt.expect_error(format('SELECT public.business_add_expense(%L, 0, %L, %L, %L)', dbt.id('biz'), dbt.day(0), 'rent', gen_random_uuid()),
  'VEYRA_INVALID_INPUT', 'zero expense');
SELECT dbt.set('l4', public.business_ledger(dbt.id('biz'), dbt.day(0), dbt.day(0)));
SELECT dbt.ok((SELECT (s ->> 'expenses')::numeric = 300 AND (s ->> 'net')::numeric = -300 FROM (SELECT dbt.j('l4') -> 'summary' s) q),
  'expenses 300, net reduced');
SELECT dbt.ok((SELECT bool_or(x ->> 'kind' = 'expense' AND x ->> 'description' = 'Kira' AND x ->> 'source' IS NULL
                              AND x ->> 'status' = 'paid_expense' AND (x ->> 'amount')::numeric = -300)
               FROM jsonb_array_elements(dbt.j('l4') -> 'cash') x), 'expense row: category label, no channel');
SELECT dbt.ok(pg_temp.cash_matches_net(dbt.j('l4')), 'cash = net (4)');
SELECT dbt.logout();

-- A Rango booking cancelled with no collection creates nothing.
SELECT dbt.login(dbt.id('cus'));
SELECT dbt.set('r', public.create_appointment(dbt.id('svc'), dbt.id('emp'), dbt.at(dbt.day(3), '15:00'), ''));
SELECT public.cancel_appointment(dbt.id('r'), '');
SELECT dbt.logout();
SELECT dbt.eq((SELECT count(*) FROM business_ledger_entries WHERE appointment_id = dbt.id('r')), 0::bigint, 'no ledger entry');
SELECT dbt.login(dbt.id('own'));
SELECT dbt.eq(public.business_appointment_extras(dbt.id('biz'), ARRAY[dbt.id('r')]) -> dbt.v('r') ->> 'collection_status', 'not_due',
  'cancelled Rango booking: not_due');
SELECT dbt.set('l5', public.business_ledger(dbt.id('biz'), dbt.day(0), dbt.day(7)));
SELECT dbt.ok((SELECT NOT EXISTS (SELECT 1 FROM jsonb_array_elements(dbt.j('l5') -> 'pending') x WHERE x ->> 'appointment_id' = dbt.v('r'))
               AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(dbt.j('l5') -> 'cash') x WHERE x ->> 'appointment_id' = dbt.v('r'))),
  'cancelled Rango booking appears nowhere in the ledger');
SELECT dbt.ok(pg_temp.cash_matches_net(dbt.j('l5')), 'cash = net (5)');
-- The expense, voided, leaves net at 0 and the row muted.
SELECT public.business_void_ledger_entry(dbt.id('exp'), '');
SELECT dbt.set('l6', public.business_ledger(dbt.id('biz'), dbt.day(0), dbt.day(0)));
SELECT dbt.ok((SELECT (s ->> 'expenses')::numeric = 0 AND (s ->> 'net')::numeric = 0 FROM (SELECT dbt.j('l6') -> 'summary' s) q),
  'voided expense not counted');
SELECT dbt.ok(pg_temp.cash_matches_net(dbt.j('l6')), 'cash = net (6)');
SELECT dbt.logout();
ROLLBACK;
