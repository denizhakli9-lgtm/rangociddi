-- 9. Money rules from the review. Live PayTR deposits paid before transfers were tracked are 'legacy' (never
--    "Rango'dan aktarım bekleniyor"; a separate admin group; transferable once the visit is over); a deposit kept
--    on a business-cancelled booking is 'needs_review' (owner sees it, admin may transfer it); partly paid and
--    partly refunded visits stay in "Ödeme bekleyen" with their remainder; a collection that closes the bill
--    (discount) leaves nothing open; a prepayment kept after a cancellation is 'retained', not "İadesi
--    kaydedilmemiş"; a no-show owes nothing; voiding a payout keeps a commission status changed after the
--    deduction; summary-only ledger; earlier "Ödeme bekleyen" rows capped at 100 with exact totals.
SET client_min_messages = warning;
BEGIN;
SELECT dbt.settings('live', 'paytr', false);
SELECT dbt.set('cus', dbt.new_user('cus@s9.test', 'Deniz Aksoy', '0532 765 43 99'));
SELECT dbt.set('cus2', dbt.new_user('cus2@s9.test', 'Can Demir', '0533 765 43 98'));
SELECT dbt.set('own', dbt.new_user('own@s9.test', 'Selin Aydın', '+905324445599', 'business'));
SELECT dbt.set('adm', dbt.new_user('adm@s9.test', 'Rango Yönetici', NULL));
SELECT dbt.make_admin(dbt.id('adm'));
SELECT dbt.set('biz', dbt.new_business(dbt.id('own'), 'Para Kuralları Salon', 'percentage', 20));
SELECT dbt.set('svc', dbt.new_service(dbt.id('biz'), 'Keratin', 1000, 60));
SELECT dbt.set('emp', dbt.new_employee(dbt.id('biz'), 'Ayşe Koç', ARRAY[dbt.id('svc')]));

-- A Rango booking paid with live PayTR (200 TL deposit), as in scenario 3.
CREATE OR REPLACE FUNCTION pg_temp.paid_booking(p_user text, p_at timestamptz, p_oid text) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE v uuid;
BEGIN
  PERFORM dbt.login(dbt.id(p_user));
  v := public.create_appointment(dbt.id('svc'), dbt.id('emp'), p_at, '');
  PERFORM public.record_sale_consent(v, '2026-11-20', 'tr');
  PERFORM dbt.service();
  PERFORM public.paytr_begin_order(dbt.id(p_user), v, p_oid);
  IF public.paytr_apply_callback(p_oid, true, 20000, '', false) <> 'paid' THEN RAISE EXCEPTION 'payment not applied'; END IF;
  PERFORM dbt.logout();
  RETURN v;
END $$;
CREATE OR REPLACE FUNCTION pg_temp.x(p_appt text) RETURNS jsonb LANGUAGE sql AS $$
  SELECT public.business_appointment_extras(dbt.id('biz'), ARRAY[dbt.id(p_appt)]) -> dbt.v(p_appt)
$$;
CREATE OR REPLACE FUNCTION pg_temp.cand() RETURNS jsonb LANGUAGE sql AS $$
  SELECT x FROM jsonb_array_elements(public.admin_payout_candidates()) x WHERE x ->> 'business_id' = dbt.v('biz')
$$;

SELECT dbt.set('l1', pg_temp.paid_booking('cus', dbt.at(dbt.day(2), '10:00'), 'RGDBTEST000000901'));   -- legacy, visit over
SELECT dbt.set('l2', pg_temp.paid_booking('cus', dbt.at(dbt.day(3), '10:00'), 'RGDBTEST000000902'));   -- legacy, upcoming
SELECT dbt.set('n', pg_temp.paid_booking('cus2', dbt.at(dbt.day(3), '12:00'), 'RGDBTEST000000903'));    -- salon cancels
SELECT dbt.set('e', pg_temp.paid_booking('cus2', dbt.at(dbt.day(2), '12:00'), 'RGDBTEST000000904'));    -- no-show, eligible
SELECT dbt.set('pl1', (SELECT id FROM payments WHERE appointment_id = dbt.id('l1')));
SELECT dbt.set('pl2', (SELECT id FROM payments WHERE appointment_id = dbt.id('l2')));
SELECT dbt.set('pn', (SELECT id FROM payments WHERE appointment_id = dbt.id('n')));
SELECT dbt.set('pe', (SELECT id FROM payments WHERE appointment_id = dbt.id('e')));
SELECT dbt.ok((SELECT deposits_tracked_since = tracking_since FROM private.ledger_settings WHERE id = 1),
  'deposits tracked from the same moment as collections');

-- Legacy: paid 45 days ago, before the start of transfer tracking.
UPDATE payments SET paid_at = now() - interval '45 days' WHERE id IN (dbt.id('pl1'), dbt.id('pl2'));
SELECT dbt.move(dbt.id('l1'), dbt.at(dbt.day(-40), '10:00'));
SELECT dbt.move(dbt.id('e'), dbt.at(dbt.day(-2), '12:00'));
SELECT dbt.login(dbt.id('own'));
SELECT public.business_update_appointment(dbt.id('l1'), 'complete');
SELECT public.business_update_appointment(dbt.id('e'), 'no_show');
SELECT public.cancel_appointment(dbt.id('n'), 'Salon kapalı');
SELECT dbt.logout();
SELECT dbt.set('comm', (SELECT id FROM commission_records WHERE appointment_id = dbt.id('l1')));
-- The admin turns the refund down: the salon keeps the deposit, Rango has to decide (needs_review).
SELECT dbt.login(dbt.id('adm'));
SELECT public.admin_resolve_refund((SELECT id FROM refund_requests WHERE payment_id = dbt.id('pn')), false, 'İşletmede kalır');
SELECT dbt.logout();
SELECT dbt.eq((SELECT status FROM payments WHERE id = dbt.id('pn')), 'paid', 'refund rejected: deposit paid again');

SELECT dbt.login(dbt.id('own'));
SELECT dbt.ok((SELECT x ->> 'deposit_state' = 'legacy' AND (x ->> 'deposit_amount_real')::numeric = 200 FROM (SELECT pg_temp.x('l1') x) q),
  'old deposit, visit over: legacy');
SELECT dbt.eq(pg_temp.x('l2') ->> 'deposit_state', 'legacy', 'old deposit, upcoming visit: legacy (not after_appointment)');
SELECT dbt.eq(pg_temp.x('n') ->> 'deposit_state', 'needs_review', 'deposit kept on a salon-cancelled booking: needs_review');
SELECT dbt.ok((SELECT x ->> 'deposit_state' = 'eligible' AND (x ->> 'due_at_business')::numeric = 0 AND x ->> 'collection_status' = 'not_due'
               FROM (SELECT pg_temp.x('e') x) q), 'no-show with a deposit: eligible, nothing due at the salon');
SELECT dbt.set('led1', public.business_ledger(dbt.id('biz'), dbt.day(0), dbt.day(0)));
SELECT dbt.ok((SELECT (s ->> 'pending_transfer_count')::int = 1 AND (s ->> 'pending_transfer_amount')::numeric = 200
                      AND (s ->> 'legacy_deposit_count')::int = 2 AND (s ->> 'legacy_deposit_amount')::numeric = 400
                      AND (s ->> 'needs_review_count')::int = 1 AND (s ->> 'needs_review_amount')::numeric = 200
                      AND (s ->> 'after_appointment_count')::int = 0
               FROM (SELECT dbt.j('led1') -> 'summary' s) q), 'ledger: legacy and needs_review apart from pending_transfer');
SELECT dbt.eq((SELECT string_agg(x ->> 'kind' || '/' || (x ->> 'status') || '/' || (x ->> 'amount')::numeric, ',' ORDER BY x ->> 'id')
               FROM jsonb_array_elements(dbt.j('led1') -> 'pending') x WHERE x ->> 'id' IN (dbt.v('pl1'), dbt.v('pl2'), dbt.v('pn'), dbt.v('pe'))),
  (SELECT string_agg(k, ',' ORDER BY id) FROM (VALUES (dbt.v('pl1'), 'legacy_deposit/legacy_deposit/200.00'),
     (dbt.v('pl2'), 'legacy_deposit/legacy_deposit/200.00'), (dbt.v('pn'), 'needs_review/needs_review/200.00'),
     (dbt.v('pe'), 'pending_transfer/pending_transfer/200.00')) v(id, k)), 'pending rows per deposit');
SELECT dbt.logout();

SELECT dbt.login(dbt.id('adm'));
SELECT dbt.set('c1', pg_temp.cand());
SELECT dbt.ok((SELECT (c ->> 'total_eligible')::numeric = 200 AND jsonb_array_length(c -> 'items') = 1
                      AND c -> 'items' -> 0 ->> 'payment_id' = dbt.v('pe')
                      AND jsonb_array_length(c -> 'legacy') = 2 AND jsonb_array_length(c -> 'needs_review') = 1
                      AND c -> 'needs_review' -> 0 ->> 'payment_id' = dbt.v('pn')
                      AND (SELECT bool_and(i ? 'paid_at' AND i ? 'appointment_status' AND i ? 'booking_code') FROM jsonb_array_elements(c -> 'legacy') i)
               FROM (SELECT dbt.j('c1') c) q), 'admin: legacy group apart, not in total_eligible');
-- A legacy deposit on a visit that has not happened yet cannot be marked transferred (its booking can still be
-- cancelled and refunded).
SELECT dbt.expect_error(format('SELECT public.admin_record_business_payout(%L, ARRAY[%L]::uuid[], %L, %L)',
  dbt.id('biz'), dbt.id('pl2'), dbt.day(0), gen_random_uuid()), 'VEYRA_INVALID_STATE', 'legacy deposit of an upcoming visit');
-- Reconciliation: the legacy deposit of the past visit, backdated, with its commission deducted.
SELECT dbt.set('po1', public.admin_record_business_payout(dbt.id('biz'), ARRAY[dbt.id('pl1')], dbt.day(-30), gen_random_uuid(),
  ARRAY[dbt.id('comm')], 0, '', 'ESKİ-01', 'Mutabakat'));
-- The kept deposit and the eligible one, today.
SELECT dbt.set('po2', public.admin_record_business_payout(dbt.id('biz'), ARRAY[dbt.id('pn'), dbt.id('pe')], dbt.day(0), gen_random_uuid()));
SELECT dbt.logout();
SELECT dbt.eq((SELECT status FROM commission_records WHERE id = dbt.id('comm')), 'paid', 'deducted commission paid');
SELECT dbt.login(dbt.id('own'));
SELECT dbt.ok((SELECT string_agg(pg_temp.x(k) ->> 'deposit_state', ',' ORDER BY k) = 'transferred,transferred,legacy,transferred'
               FROM unnest(ARRAY['e', 'l1', 'n', 'l2']) k), 'transferred: legacy (reconciled), needs_review and eligible');
SELECT dbt.ok((SELECT (s ->> 'legacy_deposit_count')::int = 1 AND (s ->> 'needs_review_count')::int = 0
                      AND (s ->> 'pending_transfer_count')::int = 0 AND (s ->> 'rango_transfers_gross')::numeric = 400
               FROM (SELECT public.business_ledger(dbt.id('biz'), dbt.day(0), dbt.day(0)) -> 'summary' s) q), 'ledger after the transfers');
SELECT dbt.logout();

-- The admin changes the deducted commission's status afterwards; voiding the payout keeps that change.
SELECT dbt.login(dbt.id('adm'));
SELECT public.admin_set_commission_status(dbt.id('comm'), 'invoiced');
SELECT public.admin_void_business_payout(dbt.id('po1'), 'Yanlış tarih');
SELECT dbt.logout();
SELECT dbt.eq((SELECT status FROM commission_records WHERE id = dbt.id('comm')), 'invoiced', 'void does not overwrite a later status change');
SELECT dbt.login(dbt.id('own'));
SELECT dbt.eq(pg_temp.x('l1') ->> 'deposit_state', 'legacy', 'voided reconciliation: legacy again');
SELECT dbt.logout();

-- Partly paid, partly refunded, discount (closes the bill), nothing paid: business visits yesterday, 1000 each --
SELECT dbt.login(dbt.id('own'));
CREATE OR REPLACE FUNCTION pg_temp.visit(p_time text, p_name text) RETURNS uuid LANGUAGE sql AS $$
  SELECT public.business_create_appointment(dbt.id('biz'), dbt.id('svc'), dbt.id('emp'), dbt.at(dbt.day(-1), p_time),
    gen_random_uuid(), NULL, p_name, NULL, '', false, true)
$$;
SELECT dbt.set('p1', pg_temp.visit('10:00', 'Kısmi Ödeyen'));
SELECT dbt.set('p2', pg_temp.visit('11:30', 'Kısmi İade'));
SELECT dbt.set('p3', pg_temp.visit('13:00', 'İndirimli'));
SELECT dbt.set('p4', pg_temp.visit('14:30', 'Hiç Ödemeyen'));
SELECT public.business_record_collection(dbt.id('p1'), 300, 'cash', gen_random_uuid());
SELECT dbt.set('c2', public.business_record_collection(dbt.id('p2'), 600, 'card', gen_random_uuid()));
SELECT public.business_record_refund(dbt.id('c2'), 100, 'card', gen_random_uuid());
SELECT dbt.set('k3', gen_random_uuid());
SELECT dbt.set('c3', public.business_record_collection(dbt.id('p3'), 900, 'cash', dbt.id('k3'), NULL, false, true));
SELECT dbt.eq(public.business_record_collection(dbt.id('p3'), 900, 'cash', dbt.id('k3'), NULL, false, true), dbt.id('c3'),
  'discount retry: same key -> same entry');
SELECT dbt.expect_error(format('SELECT public.business_record_collection(%L, 900, %L, %L, NULL, false, false)', dbt.id('p3'), 'cash', dbt.id('k3')),
  'VEYRA_INVALID_INPUT', 'same key without closes_due: other parameters');
SELECT dbt.ok((SELECT x ->> 'collection_status' = 'partly_paid' AND (x ->> 'due_at_business')::numeric = 700 FROM (SELECT pg_temp.x('p1') x) q),
  'p1: partly paid, 700 open');
SELECT dbt.ok((SELECT x ->> 'collection_status' = 'partly_refunded' AND (x ->> 'due_at_business')::numeric = 400 FROM (SELECT pg_temp.x('p2') x) q),
  'p2: partly refunded, 400 open');
SELECT dbt.ok((SELECT x ->> 'collection_status' = 'paid' AND (x ->> 'due_at_business')::numeric = 0
                      AND (x -> 'collections' -> 0 ->> 'closes_due')::boolean AND NOT (x -> 'collections' -> 0 ->> 'retained')::boolean
               FROM (SELECT pg_temp.x('p3') x) q), 'p3: 900 closes the bill -> paid, nothing open');
SELECT dbt.set('led2', public.business_ledger(dbt.id('biz'), dbt.day(-1), dbt.day(0)));
SELECT dbt.ok((SELECT (s ->> 'awaiting_count')::int = 3 AND (s ->> 'awaiting_amount')::numeric = 2100
               FROM (SELECT dbt.j('led2') -> 'summary' s) q), 'Ödeme bekleyen: 700 + 400 + 1000');
SELECT dbt.eq((SELECT string_agg(x ->> 'status' || ':' || (x ->> 'amount')::numeric, ',' ORDER BY (x ->> 'amount')::numeric)
               FROM jsonb_array_elements(dbt.j('led2') -> 'pending') x WHERE x ->> 'kind' = 'awaiting' AND (x ->> 'date')::date >= dbt.day(-1)),
  'partly_paid:400.00,partly_paid:700.00,awaiting_payment:1000.00', 'awaiting rows: remainder, partly paid marked');
-- The Rango visit 40 days ago (legacy deposit 200) is owed 800 at the salon: an earlier-days row.
SELECT dbt.ok((SELECT (s ->> 'awaiting_older_count')::int = 1 AND (s ->> 'awaiting_older_amount')::numeric = 800
               FROM (SELECT dbt.j('led2') -> 'summary' s) q), 'earlier days: the Rango visit''s 800');
SELECT dbt.ok(NOT EXISTS (SELECT 1 FROM jsonb_array_elements(dbt.j('led2') -> 'pending') x WHERE x ->> 'appointment_id' = dbt.v('p3')),
  'discounted visit not listed');
-- The discount entry removed: the full remainder is open again. The rest of p1 paid: p1 leaves the list.
SELECT public.business_void_ledger_entry(dbt.id('c3'), 'yanlış');
SELECT dbt.ok((SELECT x ->> 'collection_status' = 'awaiting' AND (x ->> 'due_at_business')::numeric = 1000 FROM (SELECT pg_temp.x('p3') x) q),
  'discount voided: the full price is open again');
SELECT public.business_record_collection(dbt.id('p1'), 700, 'card', gen_random_uuid());
SELECT dbt.set('led3', public.business_ledger(dbt.id('biz'), dbt.day(-1), dbt.day(0)));
SELECT dbt.ok((SELECT (s ->> 'awaiting_count')::int = 3 AND (s ->> 'awaiting_amount')::numeric = 2400
               FROM (SELECT dbt.j('led3') -> 'summary' s) q), 'after: 400 + 1000 + 1000 (p1 settled)');
-- Summary-only: the same summary, no lists.
SELECT dbt.set('led3s', public.business_ledger(dbt.id('biz'), dbt.day(-1), dbt.day(0), true));
SELECT dbt.ok(dbt.j('led3s') -> 'summary' = dbt.j('led3') -> 'summary' AND dbt.j('led3s') -> 'cash' = '[]'::jsonb
              AND dbt.j('led3s') -> 'pending' = '[]'::jsonb AND jsonb_array_length(dbt.j('led3') -> 'cash') > 0,
  'summary only: same summary, empty cash and pending');

-- A visit in progress (confirmed, not ended) is not owed yet.
SELECT dbt.set('p5', public.business_create_appointment(dbt.id('biz'), dbt.id('svc'), dbt.id('emp'), dbt.at(dbt.day(5), '10:00'),
  gen_random_uuid(), NULL, 'Koltukta Müşteri'));
SELECT dbt.logout();
SELECT dbt.move(dbt.id('p5'), date_trunc('minute', now()) - interval '10 minutes');
SELECT dbt.login(dbt.id('own'));
SELECT dbt.ok((SELECT x ->> 'collection_status' = 'not_due' FROM (SELECT pg_temp.x('p5') x) q), 'in progress: not due');
SELECT dbt.ok(NOT EXISTS (SELECT 1 FROM jsonb_array_elements(public.business_ledger(dbt.id('biz'), dbt.day(-1), dbt.day(0)) -> 'pending') x
                          WHERE x ->> 'appointment_id' = dbt.v('p5')), 'in progress: not listed');

-- No-show: nothing due; a fee needs the explicit confirmation and then reads as paid ------------------------
SELECT dbt.set('ns', public.business_create_appointment(dbt.id('biz'), dbt.id('svc'), dbt.id('emp'), dbt.at(dbt.day(-1), '16:00'),
  gen_random_uuid(), NULL, 'Gelmeyen Müşteri'));
SELECT public.business_update_appointment(dbt.id('ns'), 'no_show');
SELECT dbt.ok((SELECT (x ->> 'due_at_business')::numeric = 0 AND x ->> 'collection_status' = 'not_due' FROM (SELECT pg_temp.x('ns') x) q),
  'no-show: nothing due');
SELECT dbt.expect_error(format('SELECT public.business_record_collection(%L, 200, %L, %L)', dbt.id('ns'), 'cash', gen_random_uuid()),
  'VEYRA_AMOUNT_ABOVE_DUE', 'no-show fee without the confirmation');
SELECT public.business_record_collection(dbt.id('ns'), 200, 'cash', gen_random_uuid(), NULL, true);
SELECT dbt.ok((SELECT x ->> 'collection_status' = 'paid' AND (x ->> 'due_at_business')::numeric = 0 FROM (SELECT pg_temp.x('ns') x) q),
  'no-show fee recorded: paid');
SELECT dbt.ok(NOT EXISTS (SELECT 1 FROM jsonb_array_elements(public.business_ledger(dbt.id('biz'), dbt.day(-1), dbt.day(0)) -> 'pending') x
                          WHERE x ->> 'appointment_id' = dbt.v('ns')), 'no-show never in Ödeme bekleyen');

-- Prepayment kept after a cancellation --------------------------------------------------------------------
SELECT dbt.set('r', public.business_create_appointment(dbt.id('biz'), dbt.id('svc'), dbt.id('emp'), dbt.at(dbt.day(4), '10:00'),
  gen_random_uuid(), NULL, 'Ön Ödemeli'));
SELECT dbt.set('rc1', public.business_record_collection(dbt.id('r'), 300, 'cash', gen_random_uuid()));
SELECT dbt.set('rc2', public.business_record_collection(dbt.id('r'), 200, 'card', gen_random_uuid()));
SELECT dbt.expect_error(format('SELECT public.business_retain_collection(%L)', dbt.id('rc1')), 'VEYRA_INVALID_STATE',
  'kept only after a cancellation');
SELECT public.cancel_appointment(dbt.id('r'), 'Müşteri gelemedi');
SELECT dbt.eq(pg_temp.x('r') ->> 'collection_status', 'refund_open', 'cancelled with 500 collected: refund_open');
SELECT public.business_retain_collection(dbt.id('rc1'), 'İptal ücreti');
SELECT public.business_retain_collection(dbt.id('rc1'), 'başka not');  -- idempotent, the first note stays
SELECT dbt.ok((SELECT retained_at IS NOT NULL AND description = 'İptal ücreti' FROM business_ledger_entries WHERE id = dbt.id('rc1')),
  'kept, with its note');
SELECT dbt.set('led4', public.business_ledger(dbt.id('biz'), dbt.day(0), dbt.day(0)));
SELECT dbt.ok((SELECT (s ->> 'refund_open_count')::int = 1 AND (s ->> 'refund_open_amount')::numeric = 200
               FROM (SELECT dbt.j('led4') -> 'summary' s) q), 'only the part not kept is owed back');
SELECT dbt.ok((SELECT bool_or(x ->> 'kind' = 'refund_open' AND (x ->> 'amount')::numeric = 200) FROM jsonb_array_elements(dbt.j('led4') -> 'pending') x),
  'refund_open row: 200');
SELECT dbt.ok((SELECT bool_or(x ->> 'id' = dbt.v('rc1') AND x ->> 'description' LIKE '% · İptal ücreti') FROM jsonb_array_elements(dbt.j('led4') -> 'cash') x),
  'kept collection shows its note');
SELECT dbt.set('rr2', public.business_record_refund(dbt.id('rc2'), 200, 'card', gen_random_uuid()));
SELECT dbt.ok((SELECT x ->> 'collection_status' = 'retained' AND (x ->> 'collected_net')::numeric = 300
                      AND (SELECT bool_and(((c ->> 'id') = dbt.v('rc1')) = (c ->> 'retained')::boolean) FROM jsonb_array_elements(x -> 'collections') c)
               FROM (SELECT pg_temp.x('r') x) q), 'rest refunded: retained (300 kept)');
SELECT dbt.ok((SELECT (s ->> 'refund_open_count')::int = 0 AND (s ->> 'business_collected')::numeric >= 300
               FROM (SELECT public.business_ledger(dbt.id('biz'), dbt.day(0), dbt.day(0)) -> 'summary' s) q),
  'nothing owed back; the kept 300 stays counted');
SELECT dbt.expect_error(format('SELECT public.business_retain_collection(%L)', dbt.id('rr2')), 'VEYRA_INVALID_INPUT', 'a refund is not kept');
SELECT dbt.expect_error(format('SELECT public.business_retain_collection(%L, %L)', dbt.id('rc2'), repeat('x', 201)), 'VEYRA_INVALID_INPUT',
  'note too long');
SELECT dbt.set('r2', public.business_create_appointment(dbt.id('biz'), dbt.id('svc'), dbt.id('emp'), dbt.at(dbt.day(4), '12:00'),
  gen_random_uuid(), NULL, 'Silinen Ödeme'));
SELECT dbt.set('r2c', public.business_record_collection(dbt.id('r2'), 100, 'cash', gen_random_uuid()));
SELECT public.business_void_ledger_entry(dbt.id('r2c'), '');
SELECT public.cancel_appointment(dbt.id('r2'), '');
SELECT dbt.expect_error(format('SELECT public.business_retain_collection(%L)', dbt.id('r2c')), 'VEYRA_INVALID_STATE', 'a voided collection is not kept');
SELECT dbt.logout();

-- Earlier "Ödeme bekleyen" rows: the newest 100 are listed, the totals stay exact ------------------------------
SELECT dbt.set('own2', dbt.new_user('own2@s9.test', 'Kalabalık Sahip', '+905324445598', 'business'));
SELECT dbt.set('biz2', dbt.new_business(dbt.id('own2'), 'Kalabalık Salon'));
SELECT dbt.set('svc2', dbt.new_service(dbt.id('biz2'), 'Kesim', 450, 30));
SELECT dbt.set('emp2', dbt.new_employee(dbt.id('biz2'), 'Usta', ARRAY[dbt.id('svc2')]));
INSERT INTO appointments (customer_id, business_id, service_id, employee_id, starts_at, ends_at, status, source,
  service_name, employee_name, duration_minutes, total_price, deposit_amount, remaining_amount, approved_at)
SELECT NULL, dbt.id('biz2'), dbt.id('svc2'), dbt.id('emp2'), t, t + interval '30 minutes', 'completed', 'business',
       'Kesim', 'Usta', 30, 450, 0, 450, now()
FROM generate_series(1, 105) g CROSS JOIN LATERAL (SELECT dbt.at(dbt.day(-1 - g / 8), '09:00') + make_interval(mins => (g % 8) * 60) AS t) tt;
SELECT dbt.login(dbt.id('own2'));
SELECT dbt.set('led5', public.business_ledger(dbt.id('biz2'), dbt.day(0), dbt.day(0)));
SELECT dbt.ok((SELECT (s ->> 'awaiting_older_count')::int = 105 AND (s ->> 'awaiting_older_amount')::numeric = 105 * 450
                      AND (s ->> 'awaiting_count')::int = 0 FROM (SELECT dbt.j('led5') -> 'summary' s) q), 'earlier days: exact totals');
SELECT dbt.eq((SELECT count(*) FROM jsonb_array_elements(dbt.j('led5') -> 'pending') x WHERE x ->> 'kind' = 'awaiting'), 100::bigint,
  'earlier days: 100 rows listed');
SELECT dbt.logout();
SELECT dbt.eq((SELECT min((x ->> 'date')::date) FROM jsonb_array_elements(dbt.j('led5') -> 'pending') x),
  (SELECT private.ist_date(starts_at) FROM appointments WHERE business_id = dbt.id('biz2') ORDER BY starts_at DESC OFFSET 99 LIMIT 1),
  'the newest 100');
ROLLBACK;
