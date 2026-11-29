-- 1. Same customer, two channels, one card. Ece books through Rango; the salon then enters a WhatsApp booking
--    for her phone number: first refused with VEYRA_CUSTOMER_MATCH (never merged silently), then saved on her
--    card. The card shows both appointments (sources rango + business); salon collections on both are reported
--    separately as business_collected and rango_in_salon.
SET client_min_messages = warning;
BEGIN;
SELECT dbt.settings('test');
SELECT dbt.set('ece', dbt.new_user('ece@s1.test', 'Ece Yılmaz', '+905321112233'));
SELECT dbt.set('own', dbt.new_user('own@s1.test', 'Selin Aydın', '+905324445566', 'business'));
SELECT dbt.set('biz', dbt.new_business(dbt.id('own'), 'Atölye Saç'));
SELECT dbt.set('svc', dbt.new_service(dbt.id('biz'), 'Saç Kesimi', 600, 60));
SELECT dbt.set('emp', dbt.new_employee(dbt.id('biz'), 'Mert Yıldız', ARRAY[dbt.id('svc')]));

-- Phone keys (same rules as phoneKey() in src/pages/owner/ledgerApi.ts).
SELECT dbt.eq(private.phone_key(i), o, 'phone_key(' || coalesce(i, 'NULL') || ')')
FROM (VALUES ('0532 111 22 33', '5321112233'), ('+90 532 111 2233', '5321112233'), ('905321112233', '5321112233'),
             ('0090 532 111 22 33', '5321112233'), ('5321112233', '5321112233'), ('(0232) 444 55 66', '2324445566'),
             ('123456', NULL), ('', NULL), (NULL, NULL)) AS t(i, o);

-- Ece books on Rango (no deposit at this salon).
SELECT dbt.login(dbt.id('ece'));
SELECT dbt.set('ar', public.create_appointment(dbt.id('svc'), dbt.id('emp'), dbt.at(dbt.day(1), '10:00'), ''));
SELECT dbt.logout();

-- The owner types her number for a WhatsApp booking: the matching card must be chosen explicitly.
SELECT dbt.login(dbt.id('own'));
SELECT dbt.set('list1', public.business_customer_list(dbt.id('biz'))::text);
SELECT dbt.eq(jsonb_array_length(dbt.v('list1')::jsonb), 1, 'one card after the Rango booking');
SELECT dbt.set('card', (dbt.v('list1')::jsonb -> 0 ->> 'id'));
SELECT dbt.ok((SELECT (c ->> 'name') = 'Ece Yılmaz' AND (c ->> 'phone_key') = '5321112233' AND (c ->> 'is_rango')::boolean
                      AND (c ->> 'profile_visible')::boolean FROM (SELECT dbt.v('list1')::jsonb -> 0 AS c) x),
  'card shows her profile (real booking at this salon)');

SELECT dbt.set('key1', gen_random_uuid());
SELECT dbt.expect_error(format(
  'SELECT public.business_create_appointment(%L, %L, %L, %L, %L, NULL, %L, %L, %L)',
  dbt.id('biz'), dbt.id('svc'), dbt.id('emp'), dbt.at(dbt.day(2), '14:00'), dbt.id('key1'), 'Ece Y.', '0532 111 22 33', 'WhatsApp'),
  'VEYRA_CUSTOMER_MATCH', 'same phone, no card chosen');
SELECT dbt.eq((SELECT count(*) FROM business_customers WHERE business_id = dbt.id('biz')), 1::bigint, 'no second card was created');

-- After a definite error the form takes a new key; now with her card.
SELECT dbt.set('key2', gen_random_uuid());
SELECT dbt.set('ab', public.business_create_appointment(dbt.id('biz'), dbt.id('svc'), dbt.id('emp'), dbt.at(dbt.day(2), '14:00'),
  dbt.id('key2'), dbt.id('card'), NULL, NULL, 'WhatsApp'));
SELECT dbt.eq(public.business_create_appointment(dbt.id('biz'), dbt.id('svc'), dbt.id('emp'), dbt.at(dbt.day(2), '14:00'),
  dbt.id('key2'), dbt.id('card'), NULL, NULL, 'WhatsApp'), dbt.id('ab'), 'retry with the same key returns the same appointment');
SELECT dbt.expect_error(format(
  'SELECT public.business_create_appointment(%L, %L, %L, %L, %L, %L, NULL, NULL, %L)',
  dbt.id('biz'), dbt.id('svc'), dbt.id('emp'), dbt.at(dbt.day(2), '15:00'), dbt.id('key2'), dbt.id('card'), 'WhatsApp'),
  'VEYRA_INVALID_INPUT', 'same key with other parameters');
SELECT dbt.logout();
SELECT dbt.ok((SELECT source = 'business' AND customer_id IS NULL AND business_customer_id = dbt.id('card')
               FROM appointments WHERE id = dbt.id('ab')), 'WhatsApp booking on her card, no Rango link');

-- The card's history: both channels.
SELECT dbt.login(dbt.id('own'));
SELECT dbt.set('detail', public.business_customer_detail(dbt.id('card'))::text);
SELECT dbt.eq(jsonb_array_length(dbt.v('detail')::jsonb -> 'appointments'), 2, 'card detail lists 2 appointments');
SELECT dbt.eq((SELECT string_agg(x ->> 'source', ',' ORDER BY x ->> 'source') FROM jsonb_array_elements(dbt.v('detail')::jsonb -> 'appointments') x),
  'business,rango', 'sources rango + business');
SELECT dbt.eq(jsonb_array_length(dbt.v('detail')::jsonb -> 'matches'), 0, 'no duplicate cards');
SELECT dbt.set('ex', public.business_appointment_extras(dbt.id('biz'), ARRAY[dbt.id('ar'), dbt.id('ab')])::text);
SELECT dbt.eq(dbt.v('ex')::jsonb -> dbt.v('ab') ->> 'customer_name', 'Ece Yılmaz', 'business appointment shows her name');
SELECT dbt.eq(dbt.v('ex')::jsonb -> dbt.v('ar') ->> 'customer_phone', '+905321112233', 'Rango appointment shows her phone');
SELECT dbt.eq(dbt.v('ex')::jsonb -> dbt.v('ar') ->> 'source', 'rango', 'extras source rango');
SELECT dbt.logout();

-- Both visits took place; the salon records what it received.
SELECT dbt.move(dbt.id('ar'), dbt.at(dbt.day(-1), '10:00'));
SELECT dbt.move(dbt.id('ab'), dbt.at(dbt.day(-1), '14:00'));
SELECT dbt.login(dbt.id('own'));
SELECT public.business_update_appointment(dbt.id('ar'), 'complete');
SELECT public.business_update_appointment(dbt.id('ab'), 'complete');
SELECT dbt.eq(public.business_appointment_extras(dbt.id('biz'), ARRAY[dbt.id('ab')]) -> dbt.v('ab') ->> 'collection_status', 'awaiting',
  'completed visit without a collection: awaiting');
SELECT public.business_record_collection(dbt.id('ar'), 600, 'card', gen_random_uuid());
SELECT public.business_record_collection(dbt.id('ab'), 600, 'cash', gen_random_uuid());
SELECT dbt.set('led', public.business_ledger(dbt.id('biz'), dbt.day(0), dbt.day(0))::text);
SELECT dbt.eq((dbt.v('led')::jsonb -> 'summary' ->> 'business_collected')::numeric, 600, 'business_collected 600');
SELECT dbt.eq((dbt.v('led')::jsonb -> 'summary' ->> 'rango_in_salon')::numeric, 600, 'rango_in_salon 600');
SELECT dbt.eq((dbt.v('led')::jsonb -> 'summary' ->> 'rango_collected')::numeric, 600, 'rango_collected 600');
SELECT dbt.eq((dbt.v('led')::jsonb -> 'summary' ->> 'net')::numeric, 1200, 'net 1200');
SELECT dbt.eq((SELECT sum((x ->> 'amount')::numeric) FROM jsonb_array_elements(dbt.v('led')::jsonb -> 'cash') x
               WHERE NOT (x ->> 'voided')::boolean), 1200::numeric, 'cash rows sum = net');
SELECT dbt.eq((SELECT string_agg(x ->> 'source', ',' ORDER BY x ->> 'source') FROM jsonb_array_elements(dbt.v('led')::jsonb -> 'cash') x),
  'business,rango', 'each collection in its channel');
SELECT dbt.ok((SELECT bool_and(x ->> 'description' = 'Saç Kesimi · Ece Yılmaz') FROM jsonb_array_elements(dbt.v('led')::jsonb -> 'cash') x),
  'descriptions derived on read');
SELECT dbt.set('card2', public.business_customer_detail(dbt.id('card')) -> 'customer');
SELECT dbt.logout();
SELECT dbt.ok((SELECT (c ->> 'visits')::int = 2 AND (c ->> 'rango_visits')::int = 1 AND (c ->> 'business_visits')::int = 1
                      AND (c ->> 'collected')::numeric = 1200 FROM (SELECT dbt.v('card2')::jsonb AS c) x),
  'card totals: 2 visits (1 Rango, 1 business), 1200 collected');

-- Ece herself never sees the salon's WhatsApp booking or her card.
SELECT dbt.login(dbt.id('ece'));
SELECT dbt.eq((SELECT count(*) FROM appointments WHERE id = dbt.id('ab')), 0::bigint, 'customer does not see the business booking');
SELECT dbt.eq((SELECT count(*) FROM business_customers), 0::bigint, 'customer does not see cards');
SELECT dbt.eq((SELECT count(*) FROM business_ledger_entries), 0::bigint, 'customer does not see the ledger');
SELECT dbt.logout();
ROLLBACK;
