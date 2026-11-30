-- 3. A real PayTR deposit and Rango's transfer to the business.
--    Live PayTR: paytr_begin_order + paytr_apply_callback (service_role) -> payment paid, PAYTR-<oid>. A repeated
--    notification returns 'duplicate' and changes nothing. Until the visit the deposit is "Randevu sonrası
--    aktarılacak" (after_appointment), then "Rango'dan aktarım bekleniyor" (eligible); it is in neither net nor
--    rango_collected. An admin records the transfer with a commission deduction: one transfer row (gross) + one
--    deduction row on transferred_on, counted once; same key -> same payout; the same payment again ->
--    VEYRA_ALREADY_TRANSFERRED; a payout dated last month is not in this month (its deposit, paid last month, is a
--    'legacy' one: transferable, backdated); voiding restores the balance and the commission status.
SET client_min_messages = warning;
BEGIN;
SELECT dbt.settings('live', 'paytr', false);
SELECT dbt.set('cus', dbt.new_user('cus@s3.test', 'Deniz Aksoy', '0532 765 43 21'));
SELECT dbt.set('own', dbt.new_user('own@s3.test', 'Selin Aydın', '+905324445522', 'business'));
SELECT dbt.set('own_b', dbt.new_user('ownb@s3.test', 'Başka Sahip', '+905324445533', 'business'));
SELECT dbt.set('adm', dbt.new_user('adm@s3.test', 'Rango Yönetici', NULL));
SELECT dbt.make_admin(dbt.id('adm'));
SELECT dbt.set('biz', dbt.new_business(dbt.id('own'), 'Kaporalı Salon', 'percentage', 20));
SELECT dbt.set('svc', dbt.new_service(dbt.id('biz'), 'Keratin', 1000, 60));
SELECT dbt.set('emp', dbt.new_employee(dbt.id('biz'), 'Ayşe Koç', ARRAY[dbt.id('svc')]));
SELECT dbt.set('bizb', dbt.new_business(dbt.id('own_b'), 'Başka Salon'));

-- Booking + PayTR payment -------------------------------------------------------------------------------------
SELECT dbt.login(dbt.id('cus'));
SELECT dbt.set('a', public.create_appointment(dbt.id('svc'), dbt.id('emp'), dbt.at(dbt.day(3), '10:00'), ''));
SELECT public.record_sale_consent(dbt.id('a'), '2026-11-20', 'tr');
SELECT dbt.logout();
SELECT dbt.service();
SELECT dbt.eq((public.paytr_begin_order(dbt.id('cus'), dbt.id('a'), 'RGDBTEST000000001') ->> 'amount_kurus')::int, 20000, 'order for the 200 TL deposit');
SELECT dbt.eq(public.paytr_apply_callback('RGDBTEST000000001', true, 20000, '', false), 'paid', 'PayTR success confirms the booking');
SELECT dbt.logout();
SELECT dbt.ok((SELECT status = 'paid' AND provider_payment_id = 'PAYTR-RGDBTEST000000001' AND amount = 200
               FROM payments WHERE appointment_id = dbt.id('a')), 'payment paid with a PAYTR- id');
SELECT dbt.set('pay', (SELECT id FROM payments WHERE appointment_id = dbt.id('a')));
SELECT dbt.eq((SELECT status FROM appointments WHERE id = dbt.id('a')), 'confirmed', 'booking confirmed');

SELECT dbt.login(dbt.id('own'));
SELECT dbt.set('led0', public.business_ledger(dbt.id('biz'), dbt.day(0), dbt.day(0)));
SELECT dbt.logout();
SELECT dbt.service();
SELECT dbt.eq(public.paytr_apply_callback('RGDBTEST000000001', true, 20000, '', false), 'duplicate', 'repeated notification');
SELECT dbt.logout();
SELECT dbt.eq((SELECT count(*) FROM payments WHERE appointment_id = dbt.id('a')), 1::bigint, 'no second payment row');
SELECT dbt.login(dbt.id('own'));
SELECT dbt.eq(public.business_ledger(dbt.id('biz'), dbt.day(0), dbt.day(0)), dbt.j('led0'), 'ledger unchanged by the repeat');
SELECT dbt.ok((SELECT (s ->> 'after_appointment_amount')::numeric = 200 AND (s ->> 'after_appointment_count')::int = 1
                      AND (s ->> 'pending_transfer_amount')::numeric = 0 AND (s ->> 'net')::numeric = 0
                      AND (s ->> 'rango_collected')::numeric = 0 FROM (SELECT dbt.j('led0') -> 'summary' s) q),
  'before the visit: after_appointment 200, not in net / rango_collected');
SELECT dbt.eq((SELECT x ->> 'kind' FROM jsonb_array_elements(dbt.j('led0') -> 'pending') x), 'after_appointment', 'pending row');
SELECT dbt.eq(public.business_appointment_extras(dbt.id('biz'), ARRAY[dbt.id('a')]) -> dbt.v('a') ->> 'deposit_state', 'after_appointment',
  'extras: after_appointment');
SELECT dbt.logout();

-- The visit takes place -----------------------------------------------------------------------------------------
SELECT dbt.move(dbt.id('a'), dbt.at(dbt.day(-1), '10:00'));
SELECT dbt.login(dbt.id('own'));
SELECT public.business_update_appointment(dbt.id('a'), 'complete');
SELECT dbt.set('xa', public.business_appointment_extras(dbt.id('biz'), ARRAY[dbt.id('a')]) -> dbt.v('a'));
SELECT dbt.ok((SELECT x ->> 'deposit_state' = 'eligible' AND (x ->> 'deposit_amount_real')::numeric = 200
                      AND (x ->> 'price_due')::numeric = 800 AND (x ->> 'due_at_business')::numeric = 800
                      AND x ->> 'collection_status' = 'awaiting' FROM (SELECT dbt.j('xa') x) q),
  'after the visit: deposit eligible, 800 due at the salon');
SELECT dbt.set('led1', public.business_ledger(dbt.id('biz'), dbt.day(0), dbt.day(0)));
SELECT dbt.ok((SELECT (s ->> 'pending_transfer_amount')::numeric = 200 AND (s ->> 'pending_transfer_count')::int = 1
                      AND (s ->> 'after_appointment_amount')::numeric = 0 AND (s ->> 'net')::numeric = 0
                      FROM (SELECT dbt.j('led1') -> 'summary' s) q), 'eligible deposit is a balance, not cash');
SELECT dbt.expect_error(format('SELECT public.admin_record_business_payout(%L, ARRAY[%L]::uuid[], %L, %L)',
  dbt.id('biz'), dbt.id('pay'), dbt.day(0), gen_random_uuid()), 'VEYRA_FORBIDDEN', 'owner cannot record transfers');
SELECT dbt.logout();
SELECT dbt.set('comm', (SELECT id FROM commission_records WHERE appointment_id = dbt.id('a')));
SELECT dbt.eq((SELECT commission_amount FROM commission_records WHERE id = dbt.id('comm')), 100.00, 'commission 100');

-- Admin records the transfer (deposit 200 - commission 100) --------------------------------------------------
SELECT dbt.login(dbt.id('adm'));
SELECT dbt.set('cand', (SELECT x FROM jsonb_array_elements(public.admin_payout_candidates()) x WHERE x ->> 'business_id' = dbt.v('biz')));
SELECT dbt.ok((SELECT (c ->> 'total_eligible')::numeric = 200 AND c -> 'items' -> 0 ->> 'payment_id' = dbt.v('pay')
                      AND c -> 'commissions' -> 0 ->> 'id' = dbt.v('comm') FROM (SELECT dbt.j('cand') c) q),
  'candidate: the eligible deposit and the commission');
SELECT dbt.set('k1', gen_random_uuid());
SELECT dbt.set('p1', public.admin_record_business_payout(dbt.id('biz'), ARRAY[dbt.id('pay')], dbt.day(0), dbt.id('k1'),
  ARRAY[dbt.id('comm')], 0, '', 'REF-001', ''));
SELECT dbt.eq(public.admin_record_business_payout(dbt.id('biz'), ARRAY[dbt.id('pay')], dbt.day(0), dbt.id('k1'),
  ARRAY[dbt.id('comm')], 0, '', 'REF-001', ''), dbt.id('p1'), 'same key -> same payout');
SELECT dbt.expect_error(format('SELECT public.admin_record_business_payout(%L, ARRAY[%L]::uuid[], %L, %L)',
  dbt.id('biz'), dbt.id('pay'), dbt.day(0), gen_random_uuid()), 'VEYRA_ALREADY_TRANSFERRED', 'same payment again');
SELECT dbt.expect_error(format('SELECT public.admin_record_business_payout(%L, ARRAY[%L]::uuid[], %L, %L)',
  dbt.id('bizb'), dbt.id('pay'), dbt.day(0), gen_random_uuid()), 'VEYRA_NOT_FOUND', 'payment of another business');
SELECT dbt.logout();
SELECT dbt.ok((SELECT gross_amount = 200 AND deduction_amount = 100 AND amount = 100 AND transferred_on = dbt.day(0)
               FROM business_payouts WHERE id = dbt.id('p1')), 'payout 200 - 100 = 100 wired');
SELECT dbt.eq((SELECT status FROM commission_records WHERE id = dbt.id('comm')), 'paid', 'deducted commission marked paid');
SELECT dbt.ok(EXISTS (SELECT 1 FROM notifications WHERE user_id = dbt.id('own') AND type = 'payout' AND link = '/isletme/gelir-gider'),
  'owner notified');
SELECT dbt.expect_error(format('UPDATE payments SET status = %L WHERE id = %L', 'refund_pending', dbt.id('pay')),
  'VEYRA_ALREADY_TRANSFERRED', 'a transferred deposit cannot be refunded before the payout is voided');

SELECT dbt.login(dbt.id('own'));
SELECT dbt.set('led2', public.business_ledger(dbt.id('biz'), dbt.day(0), dbt.day(0)));
SELECT dbt.ok((SELECT (s ->> 'rango_transfers_gross')::numeric = 200 AND (s ->> 'rango_deductions')::numeric = 100
                      AND (s ->> 'rango_collected')::numeric = 100 AND (s ->> 'net')::numeric = 100
                      AND (s ->> 'pending_transfer_amount')::numeric = 0 AND (s ->> 'rango_in_salon')::numeric = 0
                      FROM (SELECT dbt.j('led2') -> 'summary' s) q), 'transfer counted once: gross 200, deduction 100');
SELECT dbt.eq((SELECT string_agg((x ->> 'kind') || ':' || (x ->> 'amount')::numeric, ',' ORDER BY x ->> 'kind')
               FROM jsonb_array_elements(dbt.j('led2') -> 'cash') x), 'deduction:-100.00,transfer:200.00', 'cash rows: transfer + deduction');
SELECT dbt.eq((SELECT sum((x ->> 'amount')::numeric) FROM jsonb_array_elements(dbt.j('led2') -> 'cash') x WHERE NOT (x ->> 'voided')::boolean),
  (dbt.j('led2') -> 'summary' ->> 'net')::numeric, 'cash rows sum = net');
SELECT dbt.ok((SELECT x ->> 'description' LIKE 'Rango aktarımı · 1 randevu · REF-001' FROM jsonb_array_elements(dbt.j('led2') -> 'cash') x
               WHERE x ->> 'kind' = 'transfer'), 'transfer description');
SELECT dbt.ok((SELECT x ->> 'deposit_state' = 'transferred' AND (x ->> 'deposit_transferred_on')::date = dbt.day(0)
               FROM (SELECT public.business_appointment_extras(dbt.id('biz'), ARRAY[dbt.id('a')]) -> dbt.v('a') x) q), 'extras: transferred');
SELECT dbt.eq((SELECT count(*) FROM business_payouts), 1::bigint, 'owner reads own payout');
SELECT dbt.eq((SELECT count(*) FROM business_payout_items), 1::bigint, 'owner reads own payout item');
SELECT dbt.logout();

-- A second deposit transferred last month: not in this month's figures ---------------------------------------
SELECT dbt.set('m0', date_trunc('month', dbt.day(0))::date::text);                       -- 1st of this month
SELECT dbt.set('pm', (date_trunc('month', dbt.day(0)) - interval '1 month')::date::text); -- 1st of last month
SELECT dbt.login(dbt.id('cus'));
SELECT dbt.set('b', public.create_appointment(dbt.id('svc'), dbt.id('emp'), dbt.at(dbt.day(4), '12:00'), ''));
SELECT dbt.logout();
SELECT dbt.service();
SELECT public.paytr_begin_order(dbt.id('cus'), dbt.id('b'), 'RGDBTEST000000002');
SELECT dbt.eq(public.paytr_apply_callback('RGDBTEST000000002', true, 20000, '', false), 'paid', 'second deposit paid');
SELECT dbt.logout();
SELECT dbt.set('payb', (SELECT id FROM payments WHERE appointment_id = dbt.id('b')));
SELECT dbt.move(dbt.id('b'), dbt.at(dbt.v('pm')::date + 2, '12:00'));
UPDATE payments SET paid_at = dbt.at(dbt.v('pm')::date + 1, '09:00') WHERE id = dbt.id('payb');
SELECT dbt.login(dbt.id('own'));
SELECT public.business_update_appointment(dbt.id('b'), 'complete');
SELECT dbt.eq(public.business_appointment_extras(dbt.id('biz'), ARRAY[dbt.id('b')]) -> dbt.v('b') ->> 'deposit_state', 'legacy',
  'paid last month, before transfers were tracked: legacy (reconciled by the admin below)');
SELECT dbt.login(dbt.id('adm'));
SELECT dbt.expect_error(format('SELECT public.admin_record_business_payout(%L, ARRAY[%L]::uuid[], %L, %L)',
  dbt.id('biz'), dbt.id('payb'), dbt.v('pm'), gen_random_uuid()), 'VEYRA_INVALID_INPUT', 'transfer dated before the payment');
SELECT dbt.expect_error(format('SELECT public.admin_record_business_payout(%L, ARRAY[%L]::uuid[], %L, %L)',
  dbt.id('biz'), dbt.id('payb'), dbt.day(1), gen_random_uuid()), 'VEYRA_INVALID_INPUT', 'transfer dated in the future');
SELECT dbt.set('p2', public.admin_record_business_payout(dbt.id('biz'), ARRAY[dbt.id('payb')], dbt.v('pm')::date + 5, gen_random_uuid()));
SELECT dbt.ok(jsonb_array_length(public.admin_business_payouts(dbt.id('biz'))) = 2, 'admin lists both payouts');
SELECT dbt.login(dbt.id('own'));
SELECT dbt.eq((public.business_ledger(dbt.id('biz'), dbt.v('m0')::date, dbt.day(0)) -> 'summary' ->> 'rango_transfers_gross')::numeric, 200,
  'this month: only this month''s transfer');
SELECT dbt.eq((public.business_ledger(dbt.id('biz'), dbt.v('pm')::date, dbt.v('m0')::date - 1) -> 'summary' ->> 'rango_transfers_gross')::numeric, 200,
  'last month: last month''s transfer');

-- Void the first payout: balance and commission status come back ------------------------------------------
SELECT dbt.login(dbt.id('adm'));
SELECT public.admin_void_business_payout(dbt.id('p1'), 'Hatalı kayıt');
SELECT public.admin_void_business_payout(dbt.id('p1'), 'Hatalı kayıt');  -- idempotent
SELECT dbt.logout();
SELECT dbt.eq((SELECT status FROM commission_records WHERE id = dbt.id('comm')), 'pending', 'commission status restored');
SELECT dbt.ok((SELECT voided_at IS NOT NULL FROM business_payouts WHERE id = dbt.id('p1')), 'payout voided, kept');
SELECT dbt.login(dbt.id('own'));
SELECT dbt.set('led3', public.business_ledger(dbt.id('biz'), dbt.day(0), dbt.day(0)));
SELECT dbt.ok((SELECT (s ->> 'rango_transfers_gross')::numeric = 0 AND (s ->> 'rango_deductions')::numeric = 0
                      AND (s ->> 'net')::numeric = 0 AND (s ->> 'pending_transfer_amount')::numeric = 200
                      FROM (SELECT dbt.j('led3') -> 'summary' s) q), 'after void: pending again, nothing counted');
SELECT dbt.eq((SELECT count(*) FROM jsonb_array_elements(dbt.j('led3') -> 'cash') x
               WHERE (x ->> 'voided')::boolean AND x ->> 'status' = 'voided'), 2::bigint, 'voided rows listed as Silindi');
SELECT dbt.eq(public.business_appointment_extras(dbt.id('biz'), ARRAY[dbt.id('a')]) -> dbt.v('a') ->> 'deposit_state', 'eligible',
  'deposit eligible again');
SELECT dbt.logout();
-- It can be transferred again (the voided item no longer counts).
SELECT dbt.login(dbt.id('adm'));
SELECT dbt.set('p3', public.admin_record_business_payout(dbt.id('biz'), ARRAY[dbt.id('pay')], dbt.day(0), gen_random_uuid(),
  ARRAY[dbt.id('comm')], 15, 'PayTR hizmet bedeli'));
SELECT dbt.logout();
SELECT dbt.ok((SELECT gross_amount = 200 AND deduction_amount = 115 AND amount = 85 FROM business_payouts WHERE id = dbt.id('p3')),
  're-recorded with commission + other deduction');
SELECT dbt.login(dbt.id('own'));
SELECT dbt.set('led4', public.business_ledger(dbt.id('biz'), dbt.day(0), dbt.day(0)));
SELECT dbt.eq((dbt.j('led4') -> 'summary' ->> 'rango_collected')::numeric, 85, 'rango_collected = wired amount');
SELECT dbt.eq((SELECT sum((x ->> 'amount')::numeric) FROM jsonb_array_elements(dbt.j('led4') -> 'cash') x WHERE NOT (x ->> 'voided')::boolean),
  (dbt.j('led4') -> 'summary' ->> 'net')::numeric, 'cash rows sum = net after void and re-record');
SELECT dbt.logout();
ROLLBACK;
