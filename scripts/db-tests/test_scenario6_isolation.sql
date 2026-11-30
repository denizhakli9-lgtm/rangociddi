-- 6. Isolation. The owner of business B cannot read business A's cards, ledger entries or payouts, and every new
--    owner RPC answers VEYRA_NOT_FOUND for A's ids. anon has no EXECUTE on any new function and no SELECT on the
--    new tables. A Rango customer sees neither cards nor the salon's own appointments on her card. Admins cannot
--    read customer cards. Anonymous sessions and internal helpers are locked out.
SET client_min_messages = warning;
BEGIN;
SELECT dbt.settings('test');
SELECT dbt.set('oa', dbt.new_user('oa@s6.test', 'Sahip A', '+905320000061', 'business'));
SELECT dbt.set('ob', dbt.new_user('ob@s6.test', 'Sahip B', '+905320000062', 'business'));
SELECT dbt.set('cus', dbt.new_user('cus@s6.test', 'Ece Yılmaz', '+905321116666'));
SELECT dbt.set('adm', dbt.new_user('adm@s6.test', 'Rango Yönetici', NULL));
SELECT dbt.make_admin(dbt.id('adm'));
SELECT dbt.set('ba', dbt.new_business(dbt.id('oa'), 'Salon A'));
SELECT dbt.set('bb', dbt.new_business(dbt.id('ob'), 'Salon B'));
SELECT dbt.set('sa', dbt.new_service(dbt.id('ba'), 'Kesim', 500, 30));
SELECT dbt.set('sb', dbt.new_service(dbt.id('bb'), 'Kesim', 500, 30));
SELECT dbt.set('ea', dbt.new_employee(dbt.id('ba'), 'Çalışan A', ARRAY[dbt.id('sa')]));
SELECT dbt.set('eb', dbt.new_employee(dbt.id('bb'), 'Çalışan B', ARRAY[dbt.id('sb')]));

-- Business A's data: a Rango booking (card of the customer), a business appointment on her card, a manual
-- card, a collection + refund, an expense and (as postgres) a payout.
SELECT dbt.login(dbt.id('cus'));
SELECT dbt.set('ar', public.create_appointment(dbt.id('sa'), dbt.id('ea'), dbt.at(dbt.day(1), '10:00'), ''));
SELECT dbt.login(dbt.id('oa'));
SELECT dbt.set('card_cus', (SELECT business_customer_id FROM appointments WHERE id = dbt.id('ar')));
SELECT dbt.set('am', public.business_create_appointment(dbt.id('ba'), dbt.id('sa'), dbt.id('ea'), dbt.at(dbt.day(1), '12:00'),
  gen_random_uuid(), dbt.id('card_cus')));
SELECT dbt.set('card_m', public.business_save_customer(dbt.id('ba'), gen_random_uuid(), NULL, 'Manuel Müşteri', '0555 000 11 22', 'not'));
SELECT dbt.set('col', public.business_record_collection(dbt.id('am'), 500, 'cash', gen_random_uuid()));
SELECT dbt.set('ref', public.business_record_refund(dbt.id('col'), 100, 'cash', gen_random_uuid()));
SELECT dbt.set('exp', public.business_add_expense(dbt.id('ba'), 250, dbt.day(0), 'supplies', gen_random_uuid()));
SELECT dbt.logout();
INSERT INTO business_payouts (business_id, gross_amount, deduction_amount, amount, transferred_on)
VALUES (dbt.id('ba'), 100, 10, 90, dbt.day(0)) RETURNING id AS payout \gset
INSERT INTO business_payout_deductions (payout_id, business_id, kind, amount) VALUES (:'payout', dbt.id('ba'), 'other', 10);
SELECT dbt.set('payout', :'payout');

-- Owner A sees its own rows (control).
SELECT dbt.login(dbt.id('oa'));
SELECT dbt.ok((SELECT count(*) FROM business_customers) = 2 AND (SELECT count(*) FROM business_ledger_entries) = 3
              AND (SELECT count(*) FROM business_payouts) = 1 AND (SELECT count(*) FROM business_payout_deductions) = 1,
  'owner A reads its own cards, entries and payouts');

-- Owner B: nothing of A by SELECT ------------------------------------------------------------------------------
SELECT dbt.login(dbt.id('ob'));
SELECT dbt.eq((SELECT count(*) FROM business_customers), 0::bigint, 'B: no cards of A');
SELECT dbt.eq((SELECT count(*) FROM business_ledger_entries), 0::bigint, 'B: no ledger entries of A');
SELECT dbt.eq((SELECT count(*) FROM business_payouts), 0::bigint, 'B: no payouts of A');
SELECT dbt.eq((SELECT count(*) FROM business_payout_items), 0::bigint, 'B: no payout items of A');
SELECT dbt.eq((SELECT count(*) FROM business_payout_deductions), 0::bigint, 'B: no payout deductions of A');
SELECT dbt.expect_error('INSERT INTO business_customers (business_id, full_name) VALUES (' || quote_literal(dbt.v('bb')) || ', ''X Y'')',
  'permission denied', 'no direct writes to cards');
SELECT dbt.expect_error('UPDATE business_ledger_entries SET amount = 1', 'permission denied', 'no direct writes to the ledger');

-- Owner B: every owner RPC with A's ids -----------------------------------------------------------------------
CREATE TEMP TABLE calls (label text, sql text, code text) ON COMMIT DROP;
GRANT SELECT ON calls TO authenticated;
INSERT INTO calls VALUES
  ('create_appointment(A business)', format('SELECT public.business_create_appointment(%L,%L,%L,%L,%L,NULL,%L)', dbt.v('ba'), dbt.v('sa'), dbt.v('ea'), dbt.at(dbt.day(2), '10:00'), gen_random_uuid(), 'X Y'), 'VEYRA_NOT_FOUND'),
  ('create_appointment(B business, A service)', format('SELECT public.business_create_appointment(%L,%L,%L,%L,%L,NULL,%L)', dbt.v('bb'), dbt.v('sa'), dbt.v('eb'), dbt.at(dbt.day(2), '10:00'), gen_random_uuid(), 'X Y'), 'VEYRA_NOT_FOUND'),
  ('create_appointment(B business, A employee)', format('SELECT public.business_create_appointment(%L,%L,%L,%L,%L,NULL,%L)', dbt.v('bb'), dbt.v('sb'), dbt.v('ea'), dbt.at(dbt.day(2), '10:00'), gen_random_uuid(), 'X Y'), 'VEYRA_NOT_FOUND'),
  ('create_appointment(B business, A card)', format('SELECT public.business_create_appointment(%L,%L,%L,%L,%L,%L)', dbt.v('bb'), dbt.v('sb'), dbt.v('eb'), dbt.at(dbt.day(2), '10:00'), gen_random_uuid(), dbt.v('card_m')), 'VEYRA_NOT_FOUND'),
  ('reschedule_appointment(A appointment)', format('SELECT public.business_reschedule_appointment(%L,%L,%L,%L)', dbt.v('am'), dbt.v('ea'), dbt.at(dbt.day(2), '10:00'), gen_random_uuid()), 'VEYRA_NOT_FOUND'),
  ('free_slots(A business)', format('SELECT * FROM public.business_free_slots(%L,%L,NULL,%L)', dbt.v('ba'), dbt.v('sa'), dbt.day(2)), 'VEYRA_NOT_FOUND'),
  ('free_slots(B business, A service)', format('SELECT * FROM public.business_free_slots(%L,%L,NULL,%L)', dbt.v('bb'), dbt.v('sa'), dbt.day(2)), 'VEYRA_NOT_FOUND'),
  ('customer_list(A)', format('SELECT public.business_customer_list(%L)', dbt.v('ba')), 'VEYRA_NOT_FOUND'),
  ('customer_detail(A manual card)', format('SELECT public.business_customer_detail(%L)', dbt.v('card_m')), 'VEYRA_NOT_FOUND'),
  ('customer_detail(A Rango card)', format('SELECT public.business_customer_detail(%L)', dbt.v('card_cus')), 'VEYRA_NOT_FOUND'),
  ('save_customer(A business)', format('SELECT public.business_save_customer(%L,%L,NULL,%L)', dbt.v('ba'), gen_random_uuid(), 'X Y'), 'VEYRA_NOT_FOUND'),
  ('save_customer(B business, A card)', format('SELECT public.business_save_customer(%L,%L,%L,%L)', dbt.v('bb'), gen_random_uuid(), dbt.v('card_m'), 'X Y'), 'VEYRA_NOT_FOUND'),
  ('erase_customer(A card)', format('SELECT public.business_erase_customer(%L)', dbt.v('card_m')), 'VEYRA_NOT_FOUND'),
  ('appointment_extras(A business)', format('SELECT public.business_appointment_extras(%L, ARRAY[%L]::uuid[])', dbt.v('ba'), dbt.v('am')), 'VEYRA_NOT_FOUND'),
  ('record_collection(A appointment)', format('SELECT public.business_record_collection(%L, 10, %L, %L)', dbt.v('am'), 'cash', gen_random_uuid()), 'VEYRA_NOT_FOUND'),
  ('record_refund(A collection)', format('SELECT public.business_record_refund(%L, 10, %L, %L)', dbt.v('col'), 'cash', gen_random_uuid()), 'VEYRA_NOT_FOUND'),
  ('add_expense(A business)', format('SELECT public.business_add_expense(%L, 10, %L, %L, %L)', dbt.v('ba'), dbt.day(0), 'rent', gen_random_uuid()), 'VEYRA_NOT_FOUND'),
  ('void_ledger_entry(A collection)', format('SELECT public.business_void_ledger_entry(%L)', dbt.v('col')), 'VEYRA_NOT_FOUND'),
  ('retain_collection(A collection)', format('SELECT public.business_retain_collection(%L)', dbt.v('col')), 'VEYRA_NOT_FOUND'),
  ('move_customer_appointments(A cards)', format('SELECT public.business_move_customer_appointments(%L,%L,%L)', dbt.v('card_m'),
    dbt.v('card_cus'), gen_random_uuid()), 'VEYRA_NOT_FOUND'),
  ('free_slots(B business, A appointment moved)', format('SELECT * FROM public.business_free_slots(%L,%L,NULL,%L,15,false,%L)',
    dbt.v('bb'), dbt.v('sb'), dbt.day(2), dbt.v('am')), 'VEYRA_NOT_FOUND'),
  ('ledger summary only(A)', format('SELECT public.business_ledger(%L, %L, %L, true)', dbt.v('ba'), dbt.day(0), dbt.day(0)), 'VEYRA_NOT_FOUND'),
  ('void_ledger_entry(A refund)', format('SELECT public.business_void_ledger_entry(%L)', dbt.v('ref')), 'VEYRA_NOT_FOUND'),
  ('void_ledger_entry(A expense)', format('SELECT public.business_void_ledger_entry(%L)', dbt.v('exp')), 'VEYRA_NOT_FOUND'),
  ('ledger(A)', format('SELECT public.business_ledger(%L, %L, %L)', dbt.v('ba'), dbt.day(-30), dbt.day(0)), 'VEYRA_NOT_FOUND'),
  ('admin_payout_candidates', 'SELECT public.admin_payout_candidates()', 'VEYRA_FORBIDDEN'),
  ('admin_record_business_payout', format('SELECT public.admin_record_business_payout(%L, ARRAY[]::uuid[], %L, %L)', dbt.v('ba'), dbt.day(0), gen_random_uuid()), 'VEYRA_FORBIDDEN'),
  ('admin_void_business_payout', format('SELECT public.admin_void_business_payout(%L, %L)', dbt.v('payout'), 'x'), 'VEYRA_FORBIDDEN'),
  ('admin_business_payouts', 'SELECT public.admin_business_payouts()', 'VEYRA_FORBIDDEN');
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT * FROM calls LOOP
    PERFORM dbt.expect_error(r.sql, r.code, 'owner B: ' || r.label);
  END LOOP;
END $$;
SELECT dbt.eq(public.business_appointment_extras(dbt.id('bb'), ARRAY[dbt.id('am'), dbt.id('ar')]), '{}'::jsonb,
  'extras for B with A''s ids: nothing');
SELECT dbt.logout();
SELECT dbt.ok((SELECT count(*) = 3 AND bool_and(voided_at IS NULL) FROM business_ledger_entries WHERE business_id = dbt.id('ba')),
  'A''s entries untouched');
SELECT dbt.eq((SELECT note FROM business_customers WHERE id = dbt.id('card_m')), 'not', 'A''s card untouched');

-- An anonymous (guest) session of owner A is locked out like anon.
SELECT dbt.login_anonymous(dbt.id('oa'));
SELECT dbt.eq((SELECT count(*) FROM business_customers), 0::bigint, 'anonymous session: no cards');
SELECT dbt.eq((SELECT count(*) FROM business_ledger_entries), 0::bigint, 'anonymous session: no entries');
SELECT dbt.expect_error(format('SELECT public.business_customer_list(%L)', dbt.id('ba')), 'VEYRA_FORBIDDEN', 'anonymous session: RPC refused');
SELECT dbt.logout();

-- anon: no EXECUTE on any new function, no SELECT on any new table -----------------------------------------
SELECT dbt.ok(NOT has_function_privilege('anon', f, 'EXECUTE'), 'anon cannot execute ' || f)
FROM unnest(ARRAY[
  'public.business_create_appointment(uuid,uuid,uuid,timestamptz,uuid,uuid,text,text,text,boolean,boolean)',
  'public.business_reschedule_appointment(uuid,uuid,timestamptz,uuid)',
  'public.business_free_slots(uuid,uuid,uuid,date,integer,boolean,uuid)',
  'public.business_save_customer(uuid,uuid,uuid,text,text,text,boolean)',
  'public.business_customer_list(uuid)', 'public.business_customer_detail(uuid)', 'public.business_erase_customer(uuid)',
  'public.business_appointment_extras(uuid,uuid[])',
  'public.business_record_collection(uuid,numeric,text,uuid,date,boolean,boolean)',
  'public.business_retain_collection(uuid,text)', 'public.business_move_customer_appointments(uuid,uuid,uuid)',
  'public.business_record_refund(uuid,numeric,text,uuid,date,text)',
  'public.business_add_expense(uuid,numeric,date,text,uuid,text)',
  'public.business_void_ledger_entry(uuid,text)', 'public.business_ledger(uuid,date,date,boolean)',
  'public.admin_payout_candidates()', 'public.admin_record_business_payout(uuid,uuid[],date,uuid,uuid[],numeric,text,text,text)',
  'public.admin_void_business_payout(uuid,text)', 'public.admin_business_payouts(uuid)',
  'private.business_create_appointment(uuid,uuid,uuid,timestamptz,uuid,uuid,text,text,text,boolean,boolean)',
  'private.business_ledger(uuid,date,date,boolean)', 'private.business_customer_list(uuid)', 'private.admin_record_business_payout(uuid,uuid[],date,uuid,uuid[],numeric,text,text,text)'
]) f;
-- Every function the two migrations added to schema public is in the list above (nothing slipped through).
SELECT dbt.ok(NOT has_function_privilege('anon', p.oid, 'EXECUTE'), 'anon cannot execute ' || n.nspname || '.' || p.proname)
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname IN ('public', 'private') AND (p.proname LIKE 'business\_%' OR p.proname LIKE 'admin\_%payout%')
  AND p.proname <> 'business_customer_contacts';
SELECT dbt.ok(NOT has_table_privilege('anon', t, 'SELECT') AND NOT has_table_privilege('anon', t, 'INSERT'), 'anon cannot read ' || t)
FROM unnest(ARRAY['public.business_customers', 'public.business_ledger_entries', 'public.business_payouts',
                  'public.business_payout_items', 'public.business_payout_deductions']) t;
-- Internal helpers: no client role may call them.
SELECT dbt.ok(NOT has_function_privilege('authenticated', f, 'EXECUTE') AND NOT has_function_privilege('anon', f, 'EXECUTE'),
  'internal helper locked: ' || f)
FROM unnest(ARRAY['private.appointment_money(uuid)', 'private.appointment_extra(uuid)', 'private.appointment_customer(uuid)',
  'private.business_customer_display(uuid)', 'private.business_sees_customer(uuid,uuid)', 'private.customer_card_json(uuid)',
  'private.business_cards_with_phone(uuid,text)', 'private.business_slot_problem(uuid,uuid,integer,timestamptz,uuid,boolean)',
  'private.claim_request_key(uuid,uuid,text,text)', 'private.store_request_key(uuid,uuid,text,text,uuid)',
  'private.ist_date(timestamptz)', 'private.phone_key(text)', 'private.link_appointment_customer_card()',
  'private.erase_business_customer_data()', 'private.guard_transferred_payment()', 'private.guard_message_needs_customer()',
  'private.guard_appointment_source()']) f;
SELECT dbt.anon();
SELECT dbt.expect_error(format('SELECT public.business_ledger(%L, %L, %L)', dbt.id('ba'), dbt.day(0), dbt.day(0)), 'permission denied', 'anon call');
SELECT dbt.expect_error('SELECT count(*) FROM public.business_customers', 'permission denied', 'anon select');
SELECT dbt.logout();

-- The Rango customer: no cards, and not the salon's appointment on her card ------------------------------
SELECT dbt.login(dbt.id('cus'));
SELECT dbt.eq((SELECT count(*) FROM business_customers), 0::bigint, 'customer: no cards (not even her own)');
SELECT dbt.eq((SELECT count(*) FROM appointments), 1::bigint, 'customer sees only her own Rango booking');
SELECT dbt.eq((SELECT count(*) FROM appointments WHERE id = dbt.id('am')), 0::bigint, 'customer does not see the business appointment');
SELECT dbt.eq((SELECT count(*) FROM business_ledger_entries), 0::bigint, 'customer: no ledger');
SELECT dbt.expect_error(format('SELECT public.business_customer_list(%L)', dbt.id('ba')), 'VEYRA_NOT_FOUND', 'customer: owner RPC refused');
SELECT dbt.logout();

-- Admins: no customer cards, no salon bookkeeping; transfers yes --------------------------------------------
SELECT dbt.login(dbt.id('adm'));
SELECT dbt.eq((SELECT count(*) FROM business_customers), 0::bigint, 'admin: no customer cards');
SELECT dbt.eq((SELECT count(*) FROM business_ledger_entries), 0::bigint, 'admin: no salon ledger');
SELECT dbt.ok((SELECT count(*) FROM business_payouts) >= 1, 'admin reads payouts');
SELECT dbt.expect_error(format('SELECT public.business_customer_list(%L)', dbt.id('ba')), 'VEYRA_NOT_FOUND', 'admin: customer list refused');
SELECT dbt.expect_error(format('SELECT public.business_customer_detail(%L)', dbt.id('card_m')), 'VEYRA_NOT_FOUND', 'admin: card detail refused');
SELECT dbt.expect_error(format('SELECT public.business_ledger(%L, %L, %L)', dbt.id('ba'), dbt.day(0), dbt.day(0)), 'VEYRA_NOT_FOUND', 'admin: ledger refused');
SELECT dbt.logout();
ROLLBACK;
