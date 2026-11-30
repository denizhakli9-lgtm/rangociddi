-- 7. Visibility (KVKK). A Rango customer's name, phone and e-mail reach the business only under the existing rule
--    (a real booking at this business in the last 24 months). Hold-only, rejected-only and 25-month-old customers,
--    and a business appointment on a hidden Rango card, expose no PII through extras, the customer list, the card
--    detail, duplicate matches or ledger descriptions. Account deletion wipes what businesses wrote about the
--    person (card, the salon's notes and cancel reasons on the appointments it entered on the card, ledger notes and
--    void reasons); business_erase_customer (also on a card that is no longer listed) and the owner's own erasure
--    wipe the business's cards and texts (owner: also transfer notes and request keys).
SET client_min_messages = warning;
BEGIN;
SELECT dbt.settings('test');
SELECT dbt.set('own', dbt.new_user('own@s7.test', 'Selin Aydın', '+905324445577', 'business'));
SELECT dbt.set('hold', dbt.new_user('hold@s7.test', 'Hüsnü Bekler', '+905301110001'));
SELECT dbt.set('rej', dbt.new_user('rej@s7.test', 'Reddedilen Kişi', '+905301110002'));
SELECT dbt.set('old', dbt.new_user('old@s7.test', 'Osman Eski', '+905301110003'));
SELECT dbt.set('vis', dbt.new_user('vis@s7.test', 'Vildan Görünür', '+905301110004'));
-- Deposit 100 TL and owner approval for every booking (rejections are possible).
SELECT dbt.set('biz', dbt.new_business(dbt.id('own'), 'Gizlilik Salon', 'fixed', 100, false));
SELECT dbt.set('svc', dbt.new_service(dbt.id('biz'), 'Cilt Bakımı', 800, 60));
SELECT dbt.set('emp', dbt.new_employee(dbt.id('biz'), 'Elif Uzun', ARRAY[dbt.id('svc')]));
CREATE OR REPLACE FUNCTION pg_temp.book(p_user text, p_day int, p_time text, p_pay boolean) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE v uuid;
BEGIN
  PERFORM dbt.login(dbt.id(p_user));
  v := public.create_appointment(dbt.id('svc'), dbt.id('emp'), dbt.at(dbt.day(p_day), p_time), '');
  IF p_pay THEN PERFORM public.pay_deposit(v, '4242', 'Test'); END IF;
  PERFORM dbt.logout();
  RETURN v;
END $$;
-- No PII of the person anywhere in a JSON value (name, e-mail, phone as stored and as digits).
SELECT dbt.set(u || '_pii', jsonb_build_object('name', p.full_name, 'email', p.email, 'phone', p.phone,
  'digits', right(regexp_replace(p.phone, '[^0-9]', '', 'g'), 10)))
FROM unnest(ARRAY['hold', 'rej', 'old', 'vis']) u JOIN profiles p ON p.id = dbt.id(u);
CREATE OR REPLACE FUNCTION pg_temp.no_pii(p_json jsonb, p_user text) RETURNS boolean LANGUAGE sql AS $$
  SELECT position(x ->> 'name' IN p_json::text) = 0 AND position(x ->> 'email' IN p_json::text) = 0
     AND position(x ->> 'phone' IN p_json::text) = 0 AND position(x ->> 'digits' IN p_json::text) = 0
  FROM (SELECT dbt.j(p_user || '_pii') AS x) q
$$;

SELECT dbt.set('a_hold', pg_temp.book('hold', 1, '09:00', false));                -- abandoned payment hold
SELECT dbt.set('a_rej', pg_temp.book('rej', 1, '10:00', true));                   -- paid, then declined
SELECT dbt.set('a_old', pg_temp.book('old', 1, '11:00', true));                   -- will be 25 months old
SELECT dbt.set('a_vis', pg_temp.book('vis', 1, '12:00', true));                   -- real, recent
SELECT dbt.login(dbt.id('own'));
SELECT public.business_update_appointment(dbt.id('a_rej'), 'reject', 'Uygun değil');
SELECT public.business_update_appointment(dbt.id('a_old'), 'approve');
SELECT public.business_update_appointment(dbt.id('a_vis'), 'approve');
-- While Osman's booking is current, the salon also enters a phone booking on his card.
SELECT dbt.set('card_old', (SELECT business_customer_id FROM appointments WHERE id = dbt.id('a_old')));
SELECT dbt.set('m_old', public.business_create_appointment(dbt.id('biz'), dbt.id('svc'), dbt.id('emp'), dbt.at(dbt.day(2), '15:00'),
  gen_random_uuid(), dbt.id('card_old'), NULL, NULL, 'Telefonla aradı'));
SELECT dbt.logout();
-- Osman's Rango visit is now 25 months in the past (completed).
SELECT dbt.move(dbt.id('a_old'), now() - interval '25 months');
SELECT dbt.login(dbt.id('own'));
SELECT public.business_update_appointment(dbt.id('a_old'), 'complete');

-- Extras: only the visible customer is named ---------------------------------------------------------------
SELECT dbt.set('ex', public.business_appointment_extras(dbt.id('biz'),
  ARRAY[dbt.id('a_hold'), dbt.id('a_rej'), dbt.id('a_old'), dbt.id('m_old'), dbt.id('a_vis')]));
SELECT dbt.eq(dbt.j('ex') -> dbt.v('a_vis') ->> 'customer_name', 'Vildan Görünür', 'control: visible customer named');
SELECT dbt.eq(dbt.j('ex') -> dbt.v('a_vis') ->> 'customer_email', 'vis@s7.test', 'control: visible e-mail');
SELECT dbt.ok((SELECT bool_and(dbt.j('ex') -> k ->> 'customer_name' IN ('Müşteri', 'Rango müşterisi')
                               AND dbt.j('ex') -> k ->> 'customer_phone' IS NULL AND dbt.j('ex') -> k ->> 'customer_email' IS NULL)
               FROM unnest(ARRAY[dbt.v('a_hold'), dbt.v('a_rej'), dbt.v('a_old'), dbt.v('m_old')]) k), 'hidden customers: no PII in extras');
SELECT dbt.eq(dbt.j('ex') -> dbt.v('m_old') ->> 'customer_name', 'Rango müşterisi', 'business appointment on a hidden card');
SELECT dbt.ok(pg_temp.no_pii(dbt.j('ex') - dbt.v('a_vis'), 'hold') AND pg_temp.no_pii(dbt.j('ex') - dbt.v('a_vis'), 'rej')
              AND pg_temp.no_pii(dbt.j('ex') - dbt.v('a_vis'), 'old'), 'extras: no name/phone/e-mail anywhere');

-- Customer list ---------------------------------------------------------------------------------------------
SELECT dbt.set('list', public.business_customer_list(dbt.id('biz')));
SELECT dbt.eq((SELECT count(*) FROM jsonb_array_elements(dbt.j('list')) c), 2::bigint, 'list: the visible card + the hidden card with a business appointment');
SELECT dbt.ok((SELECT c ->> 'name' = 'Rango müşterisi' AND c ->> 'phone' IS NULL AND c ->> 'email' IS NULL
                      AND NOT (c ->> 'profile_visible')::boolean AND (c ->> 'is_rango')::boolean
               FROM jsonb_array_elements(dbt.j('list')) c WHERE c ->> 'id' = dbt.v('card_old')), 'hidden card listed without PII');
SELECT dbt.ok(pg_temp.no_pii(dbt.j('list'), 'hold') AND pg_temp.no_pii(dbt.j('list'), 'rej') AND pg_temp.no_pii(dbt.j('list'), 'old'),
  'list: no hidden PII');
SELECT dbt.expect_error(format('SELECT public.business_customer_detail(%L)',
  (SELECT business_customer_id FROM appointments WHERE id = dbt.id('a_hold'))), 'VEYRA_NOT_FOUND', 'hold-only card cannot be opened');
SELECT dbt.expect_error(format('SELECT public.business_customer_detail(%L)',
  (SELECT business_customer_id FROM appointments WHERE id = dbt.id('a_rej'))), 'VEYRA_NOT_FOUND', 'rejected-only card cannot be opened');
SELECT dbt.expect_error(format('SELECT public.business_create_appointment(%L,%L,%L,%L,%L,%L)', dbt.id('biz'), dbt.id('svc'), dbt.id('emp'),
  dbt.at(dbt.day(3), '10:00'), gen_random_uuid(), (SELECT business_customer_id FROM appointments WHERE id = dbt.id('a_hold'))),
  'VEYRA_NOT_FOUND', 'hidden card id cannot be used for a booking');
SELECT dbt.expect_error(format('SELECT public.business_save_customer(%L,%L,%L,%L)', dbt.id('biz'), gen_random_uuid(),
  (SELECT business_customer_id FROM appointments WHERE id = dbt.id('a_rej')), 'Yeni İsim'), 'VEYRA_NOT_FOUND', 'hidden card cannot be edited');

-- Detail of the hidden card with a business appointment ---------------------------------------------------
SELECT dbt.set('det', public.business_customer_detail(dbt.id('card_old')));
SELECT dbt.ok(pg_temp.no_pii(dbt.j('det'), 'old'), 'detail: no PII of the 25-month-old customer');
SELECT dbt.eq(jsonb_array_length(dbt.j('det') -> 'appointments'), 2, 'detail: both appointments listed');

-- Duplicate matching never reveals hidden customers --------------------------------------------------------
SELECT dbt.ok(public.business_save_customer(dbt.id('biz'), gen_random_uuid(), NULL, 'Aynı Numara 1', '0530 111 00 01') IS NOT NULL,
  'hold-only customer''s number: no match reported');
SELECT dbt.ok(public.business_save_customer(dbt.id('biz'), gen_random_uuid(), NULL, 'Aynı Numara 2', '0530 111 00 02') IS NOT NULL,
  'rejected-only customer''s number: no match reported');
SELECT dbt.set('dup3', public.business_save_customer(dbt.id('biz'), gen_random_uuid(), NULL, 'Aynı Numara 3', '0530 111 00 03'));
SELECT dbt.eq(jsonb_array_length(public.business_customer_detail(dbt.id('dup3')) -> 'matches'), 0, 'old customer''s number: no match');
SELECT dbt.expect_error(format('SELECT public.business_save_customer(%L,%L,NULL,%L,%L)', dbt.id('biz'), gen_random_uuid(), 'Aynı Numara 4',
  '0530 111 00 04'), 'VEYRA_CUSTOMER_MATCH', 'control: the visible customer''s number is matched');
SELECT dbt.set('dup4', public.business_save_customer(dbt.id('biz'), gen_random_uuid(), NULL, 'Aynı Numara 4', '0530 111 00 04', '', true));
SELECT dbt.eq(public.business_customer_detail(dbt.id('dup4')) -> 'matches' -> 0 ->> 'name', 'Vildan Görünür', 'control: match listed');

-- Ledger descriptions ---------------------------------------------------------------------------------------
SELECT public.business_record_collection(dbt.id('a_old'), 700, 'cash', gen_random_uuid());
SELECT public.business_record_collection(dbt.id('m_old'), 800, 'card', gen_random_uuid());
SELECT dbt.set('led', public.business_ledger(dbt.id('biz'), dbt.day(0), dbt.day(0)));
SELECT dbt.eq(jsonb_array_length(dbt.j('led') -> 'cash'), 2, 'two collections');
SELECT dbt.ok(pg_temp.no_pii(dbt.j('led'), 'old'), 'ledger: no PII of the hidden customer');

-- The salon's own name for a hidden Rango customer is its own data (shown only while the profile is hidden).
SELECT public.business_save_customer(dbt.id('biz'), gen_random_uuid(), dbt.id('card_old'), 'Osman (telefon)', '0530 999 88 77', 'Hassas cilt');
SELECT dbt.eq((SELECT c ->> 'name' FROM jsonb_array_elements(public.business_customer_list(dbt.id('biz'))) c
               WHERE c ->> 'id' = dbt.v('card_old')), 'Osman (telefon)', 'business-entered name shown for the hidden card');
SELECT dbt.ok((SELECT pg_temp.no_pii(c, 'old') FROM jsonb_array_elements(public.business_customer_list(dbt.id('biz'))) c
               WHERE c ->> 'id' = dbt.v('card_old')), 'still none of the profile''s PII on his card');
-- More of what the salon wrote about Osman: a cancelled phone booking with a reason, refund notes (on his business
-- and his Rango appointment), a voided entry's reason.
SELECT dbt.set('m_old2', public.business_create_appointment(dbt.id('biz'), dbt.id('svc'), dbt.id('emp'), dbt.at(dbt.day(5), '15:00'),
  gen_random_uuid(), dbt.id('card_old'), NULL, NULL, 'Osman lateks alerjisi'));
SELECT public.cancel_appointment(dbt.id('m_old2'), 'Osman hastanede');
SELECT public.business_record_refund((SELECT id FROM business_ledger_entries WHERE appointment_id = dbt.id('m_old') AND kind = 'collection'),
  100, 'cash', gen_random_uuid(), NULL, 'Osman iade 0530 999 88 77');
SELECT public.business_record_refund((SELECT id FROM business_ledger_entries WHERE appointment_id = dbt.id('a_old') AND kind = 'collection'),
  50, 'cash', gen_random_uuid(), NULL, 'Osman Rango iadesi');
SELECT dbt.set('v_old', public.business_record_collection(dbt.id('m_old'), 10, 'cash', gen_random_uuid(), NULL, true));
SELECT public.business_void_ledger_entry(dbt.id('v_old'), 'Osman yanlış girildi');
SELECT dbt.ok(position('Osman' IN public.business_ledger(dbt.id('biz'), dbt.day(0), dbt.day(0))::text) > 0, 'control: his name is in the ledger');
SELECT dbt.logout();

-- Osman deletes his Rango account: what businesses wrote about him goes --------------------------------------
SELECT dbt.login(dbt.id('old'));
SELECT public.delete_my_account();
SELECT dbt.logout();
SELECT dbt.ok((SELECT full_name IS NULL AND phone IS NULL AND phone_key IS NULL AND note = '' FROM business_customers WHERE id = dbt.id('card_old')),
  'account deletion wiped the business-entered data on his card');
SELECT dbt.ok((SELECT bool_and(customer_note = '' AND cancellation_reason IS NULL) FROM appointments
               WHERE id IN (dbt.id('m_old'), dbt.id('m_old2'))), 'account deletion: notes and cancel reasons on his business appointments gone');
SELECT dbt.ok((SELECT count(*) = 5 AND bool_and(description = '' AND void_reason IS NULL) FROM business_ledger_entries
               WHERE appointment_id IN (dbt.id('m_old'), dbt.id('a_old'))), 'account deletion: refund notes and void reasons gone');
SELECT dbt.login(dbt.id('own'));
SELECT dbt.eq((SELECT c ->> 'name' FROM jsonb_array_elements(public.business_customer_list(dbt.id('biz'))) c
               WHERE c ->> 'id' = dbt.v('card_old')), 'Rango müşterisi', 'card shown as Rango müşterisi');
SELECT dbt.ok(position('Osman' IN public.business_ledger(dbt.id('biz'), dbt.day(0), dbt.day(0))::text) = 0, 'ledger: no trace of him');

-- business_erase_customer on a manual card ------------------------------------------------------------------
SELECT dbt.set('man', public.business_save_customer(dbt.id('biz'), gen_random_uuid(), NULL, 'Silinecek Kişi', '0544 321 00 99', 'alerji notu'));
SELECT dbt.set('m_man', public.business_create_appointment(dbt.id('biz'), dbt.id('svc'), dbt.id('emp'), dbt.at(dbt.day(4), '10:00'),
  gen_random_uuid(), dbt.id('man'), NULL, NULL, 'Kişisel not'));
SELECT dbt.set('m_man2', public.business_create_appointment(dbt.id('biz'), dbt.id('svc'), dbt.id('emp'), dbt.at(dbt.day(4), '12:00'),
  gen_random_uuid(), dbt.id('man'), NULL, NULL, ''));
SELECT public.cancel_appointment(dbt.id('m_man2'), 'Silinecek Kişi kemoterapi nedeniyle gelemiyor');
SELECT dbt.set('v_man', public.business_record_collection(dbt.id('m_man'), 100, 'cash', gen_random_uuid()));
SELECT public.business_void_ledger_entry(dbt.id('v_man'), 'Silinecek Kişi yanlış girildi 0544 321 00 99');
SELECT public.business_erase_customer(dbt.id('man'));
SELECT public.business_erase_customer(dbt.id('man'));  -- idempotent
SELECT dbt.set('dman', public.business_customer_detail(dbt.id('man')));
SELECT dbt.ok((SELECT d -> 'customer' ->> 'name' = 'Silinmiş müşteri' AND d -> 'customer' ->> 'phone' IS NULL
                      AND d -> 'customer' ->> 'note' = '' AND (d -> 'customer' ->> 'erased')::boolean
               FROM (SELECT dbt.j('dman') d) q), 'manual card erased');
SELECT dbt.eq((SELECT customer_note FROM appointments WHERE id = dbt.id('m_man')), '', 'note on its business appointment cleared');
SELECT dbt.ok((SELECT cancellation_reason IS NULL FROM appointments WHERE id = dbt.id('m_man2')), 'cancel reason cleared');
SELECT dbt.ok((SELECT void_reason IS NULL AND description = '' FROM business_ledger_entries WHERE id = dbt.id('v_man')), 'void reason cleared');
SELECT dbt.ok(position('Silinecek' IN dbt.v('dman')) = 0 AND position('0544' IN dbt.v('dman')) = 0, 'no trace in the detail');
SELECT dbt.expect_error(format('SELECT public.business_save_customer(%L,%L,%L,%L)', dbt.id('biz'), gen_random_uuid(), dbt.id('man'), 'Geri Gel'),
  'VEYRA_INVALID_STATE', 'an erased card is not edited back');
-- A Rango card: the business's note goes, the person's profile rule is unchanged.
SELECT dbt.set('card_vis', (SELECT business_customer_id FROM appointments WHERE id = dbt.id('a_vis')));
SELECT public.business_save_customer(dbt.id('biz'), gen_random_uuid(), dbt.id('card_vis'), NULL, NULL, 'VIP');
SELECT public.business_erase_customer(dbt.id('card_vis'));
SELECT dbt.ok((SELECT note = '' AND erased_at IS NULL AND full_name IS NULL AND phone IS NULL FROM business_customers WHERE id = dbt.id('card_vis')),
  'Rango card: the business''s own data is gone, the card stays usable');
SELECT public.business_save_customer(dbt.id('biz'), gen_random_uuid(), dbt.id('card_vis'), NULL, NULL, 'Yeni not');
SELECT dbt.eq((SELECT note FROM business_customers WHERE id = dbt.id('card_vis')), 'Yeni not', 'a note can be added again after erasing a Rango card');
SELECT dbt.logout();
-- A note on a card that is no longer listed (hold-only customer) can still be erased by its owner.
SELECT dbt.set('card_hold', (SELECT business_customer_id FROM appointments WHERE id = dbt.id('a_hold')));
UPDATE business_customers SET note = 'Sedef hastalığı var' WHERE id = dbt.id('card_hold');
SELECT dbt.login(dbt.id('own'));
SELECT dbt.expect_error(format('SELECT public.business_customer_detail(%L)', dbt.id('card_hold')), 'VEYRA_NOT_FOUND', 'unlisted card stays closed');
SELECT public.business_erase_customer(dbt.id('card_hold'));
SELECT dbt.eq((SELECT note FROM business_customers WHERE id = dbt.id('card_hold')), '', 'unlisted card: note erased');
-- Texts the owner erasure must remove: a note and a cancel reason on business appointments, an expense voided
-- with a reason, a transfer note.
SELECT dbt.set('m3', public.business_create_appointment(dbt.id('biz'), dbt.id('svc'), dbt.id('emp'), dbt.at(dbt.day(6), '10:00'),
  gen_random_uuid(), NULL, 'Üçüncü Kişi', NULL, 'Manuel kişi epilepsi hastası'));
SELECT dbt.set('m3_card', (SELECT business_customer_id FROM appointments WHERE id = dbt.id('m3')));
SELECT dbt.set('m4', public.business_create_appointment(dbt.id('biz'), dbt.id('svc'), dbt.id('emp'), dbt.at(dbt.day(6), '12:00'),
  gen_random_uuid(), dbt.id('m3_card'), NULL, NULL, ''));
SELECT public.cancel_appointment(dbt.id('m4'), 'Üçüncü Kişi hastanede');
SELECT dbt.set('x_exp', public.business_add_expense(dbt.id('biz'), 20, dbt.day(0), 'other', gen_random_uuid(), 'Başka Kişi'));
SELECT public.business_void_ledger_entry(dbt.id('x_exp'), 'Başka Kişi hatalı');
SELECT dbt.logout();
INSERT INTO business_payouts (business_id, gross_amount, deduction_amount, amount, transferred_on, note, voided_at, void_reason)
VALUES (dbt.id('biz'), 100, 10, 90, dbt.day(0), 'Ödeme notu', now(), 'Hatalı kayıt notu') RETURNING id AS po \gset
INSERT INTO business_payout_deductions (payout_id, business_id, kind, amount, note) VALUES (:'po', dbt.id('biz'), 'other', 10, 'Kesinti notu');
SELECT dbt.ok((SELECT count(*) > 0 FROM private.request_keys WHERE scope = dbt.id('biz')), 'control: request keys exist');

-- The owner's account is erased: every card of the business and the ledger texts go -----------------------
SELECT public.business_add_expense(dbt.id('biz'), 50, dbt.day(0), 'other', gen_random_uuid(), 'Kırtasiye') FROM (SELECT dbt.login(dbt.id('own'))) l;
SELECT dbt.logout();
SELECT private.erase_account_identity(dbt.id('own'));
SELECT dbt.ok((SELECT bool_and(note = '' AND phone IS NULL AND phone_key IS NULL AND erased_at IS NOT NULL
                               AND (CASE WHEN profile_id IS NULL THEN full_name = 'Silinmiş müşteri' ELSE full_name IS NULL END))
               FROM business_customers WHERE business_id = dbt.id('biz')), 'owner erased: every card anonymised');
SELECT dbt.eq((SELECT count(*) FROM business_ledger_entries WHERE business_id = dbt.id('biz') AND (description <> '' OR void_reason IS NOT NULL)),
  0::bigint, 'owner erased: ledger descriptions and void reasons blanked');
SELECT dbt.eq((SELECT count(*) FROM appointments WHERE business_id = dbt.id('biz') AND source = 'business'
               AND (customer_note <> '' OR cancellation_reason IS NOT NULL)), 0::bigint, 'owner erased: notes on its own appointments blanked');
SELECT dbt.ok((SELECT note = '' AND void_reason IS NULL FROM business_payouts WHERE id = :'po')
              AND (SELECT note = '' FROM business_payout_deductions WHERE payout_id = :'po'), 'owner erased: transfer notes blanked');
SELECT dbt.eq((SELECT count(*) FROM private.request_keys WHERE scope = dbt.id('biz')), 0::bigint, 'owner erased: request keys deleted');
SELECT dbt.ok((SELECT cancellation_reason = 'Uygun değil' FROM appointments WHERE id = dbt.id('a_rej')),
  'a Rango booking''s cancel reason (the customer sees it) is kept');
ROLLBACK;
