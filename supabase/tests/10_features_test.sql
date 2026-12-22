-- Feature tests for campaigns, service categories, post-payment chat and social login.
-- Run as postgres on a fresh DB with all migrations: psql -v ON_ERROR_STOP=1 -f 10_features_test.sql
\set QUIET on
SET client_min_messages = warning;

CREATE SCHEMA t;
GRANT USAGE ON SCHEMA t TO anon, authenticated, service_role;
CREATE FUNCTION t.login(p uuid) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claims', CASE WHEN p IS NULL THEN '{"role":"anon"}'
    ELSE json_build_object('sub', p, 'role', 'authenticated', 'is_anonymous', false)::text END, false); $$;
CREATE FUNCTION t.ok(c boolean, msg text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF c IS NOT TRUE THEN RAISE EXCEPTION 'ASSERT FAILED: %', msg; END IF; RAISE NOTICE 'ok: %', msg; END $$;
CREATE FUNCTION t.err(q text, code text, msg text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN EXECUTE q;
  EXCEPTION WHEN others THEN
    IF SQLERRM LIKE '%' || code || '%' THEN RAISE NOTICE 'ok: % (%)', msg, SQLERRM; RETURN; END IF;
    RAISE EXCEPTION 'ASSERT FAILED: % expected % got %', msg, code, SQLERRM;
  END;
  RAISE EXCEPTION 'ASSERT FAILED: % expected error %', msg, code;
END $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA t TO anon, authenticated, service_role;
SET client_min_messages = notice;

-- ---------------------------------------------------------------- seed
INSERT INTO auth.users (id, email, raw_user_meta_data, raw_app_meta_data, email_confirmed_at) VALUES
 ('00000000-0000-0000-0000-0000000000a1', 'owner@example.com', '{"account_type":"business","full_name":"Salon Sahibi","phone":"05321112233"}', '{"provider":"email"}', now()),
 ('00000000-0000-0000-0000-0000000000a2', 'owner2@example.com', '{"account_type":"business","full_name":"Diğer Sahip"}', '{"provider":"email"}', now()),
 ('00000000-0000-0000-0000-0000000000c1', 'cust1@example.com', '{"account_type":"customer","full_name":"Ayşe Müşteri","phone":"05329998877"}', '{"provider":"email"}', now()),
 ('00000000-0000-0000-0000-0000000000c2', 'cust2@example.com', '{"account_type":"customer","full_name":"Başka Müşteri","phone":"05329998866"}', '{"provider":"email"}', now()),
 ('00000000-0000-0000-0000-0000000000ad', 'admin@example.com', '{"full_name":"Yönetici"}', '{"provider":"email"}', now());
UPDATE profiles SET role = 'admin' WHERE id = '00000000-0000-0000-0000-0000000000ad';

INSERT INTO businesses (id, owner_id, category_id, name, slug, status, phone, deposit_type, deposit_value, auto_confirm)
SELECT '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000a1', id, 'Işıl Güzellik', 'isil-guzellik', 'approved', '0532 111 22 33', 'percentage', 20, true
FROM categories WHERE slug = 'kuafor';
INSERT INTO businesses (id, owner_id, category_id, name, slug, status, deposit_type, deposit_value)
SELECT '00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000a2', id, 'Diğer Salon', 'diger-salon', 'approved', 'percentage', 20
FROM categories WHERE slug = 'kuafor';
INSERT INTO working_hours (business_id, weekday, open_time, close_time)
SELECT b, d, '00:00', '23:59' FROM unnest(ARRAY['00000000-0000-0000-0000-0000000000b1'::uuid, '00000000-0000-0000-0000-0000000000b2']) b, generate_series(1,7) d;
INSERT INTO employees (id, business_id, full_name) VALUES
 ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000b1', 'Deniz Usta'),
 ('00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-0000000000b2', 'Can Usta');
INSERT INTO service_categories (id, business_id, name, sort_order) VALUES
 ('00000000-0000-0000-0000-00000000ca01', '00000000-0000-0000-0000-0000000000b1', 'Saç Boyama', 0),
 ('00000000-0000-0000-0000-00000000ca02', '00000000-0000-0000-0000-0000000000b1', 'Kesim', 1);
INSERT INTO services (id, business_id, name, price, duration_minutes, category_id) VALUES
 ('00000000-0000-0000-0000-00000000d001', '00000000-0000-0000-0000-0000000000b1', 'Ombre', 1000, 60, '00000000-0000-0000-0000-00000000ca01'),
 ('00000000-0000-0000-0000-00000000d002', '00000000-0000-0000-0000-0000000000b1', 'Röfle', 1000, 60, '00000000-0000-0000-0000-00000000ca01'),
 ('00000000-0000-0000-0000-00000000d003', '00000000-0000-0000-0000-0000000000b1', 'Saç Kesimi', 500, 30, '00000000-0000-0000-0000-00000000ca02'),
 ('00000000-0000-0000-0000-00000000d004', '00000000-0000-0000-0000-0000000000b2', 'Ombre (diğer)', 1000, 60, NULL);
INSERT INTO employee_services (employee_id, service_id)
SELECT '00000000-0000-0000-0000-0000000000e1', id FROM services WHERE business_id = '00000000-0000-0000-0000-0000000000b1';
INSERT INTO employee_services VALUES ('00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-00000000d004');

-- A bookable slot: tomorrow 10:00 Istanbul (and more for later tests).
CREATE TABLE t.slot AS SELECT ((((now() AT TIME ZONE 'Europe/Istanbul')::date + 1 + n) + time '10:00') AT TIME ZONE 'Europe/Istanbul') AS ts, n
FROM generate_series(0, 9) n;
GRANT SELECT ON t.slot TO authenticated;

\echo '=== Senaryo 1: Saç Boyama kategorisinde %20 indirim'
SELECT t.login('00000000-0000-0000-0000-0000000000a1'); SET ROLE authenticated;
SELECT public.save_campaign('00000000-0000-0000-0000-0000000000b1', NULL, 'Kış indirimi', now(), now() + interval '7 days',
  'percentage', 20, 'category', '00000000-0000-0000-0000-00000000ca01', NULL) AS camp1 \gset
SELECT t.err($$SELECT public.save_campaign('00000000-0000-0000-0000-0000000000b2', NULL, 'Başkasının', now(), now() + interval '1 day', 'percentage', 10, 'all')$$,
  'VEYRA_FORBIDDEN', 'sahip başka işletmeye kampanya açamaz');
SELECT t.err($$SELECT public.save_campaign('00000000-0000-0000-0000-0000000000b1', NULL, 'Yanlış kategori', now(), now() + interval '1 day', 'percentage', 10, 'services', NULL, ARRAY['00000000-0000-0000-0000-00000000d004'::uuid])$$,
  'VEYRA_NOT_FOUND', 'başka işletmenin hizmeti kampanyaya eklenemez');
SELECT t.err($$SELECT public.save_campaign('00000000-0000-0000-0000-0000000000b1', NULL, 'Yüzde fazla', now(), now() + interval '1 day', 'percentage', 120, 'all')$$,
  'VEYRA_INVALID_INPUT', 'yüzde 100 üstü reddedilir');
SELECT t.err($$SELECT public.admin_save_campaign(NULL, 'platform', NULL, 'Sahte admin', now(), now() + interval '1 day', 'percentage', 10, 'all')$$,
  'VEYRA_FORBIDDEN', 'işletme sahibi admin kampanyası açamaz');
-- A scheduled (future) campaign is not applied yet.
SELECT public.save_campaign('00000000-0000-0000-0000-0000000000b1', NULL, 'Gelecek hafta', now() + interval '3 days', now() + interval '10 days',
  'percentage', 50, 'all') AS camp_future \gset
SELECT t.ok((SELECT count(*) FROM campaigns WHERE business_id = '00000000-0000-0000-0000-0000000000b1') = 2, 'sahip kendi kampanyalarını görür');
RESET ROLE;

SELECT t.login('00000000-0000-0000-0000-0000000000c2'); SET ROLE authenticated;
SELECT t.err($$SELECT public.set_campaign_status('$$ || :'camp1' || $$', 'stopped')$$, 'VEYRA_FORBIDDEN', 'müşteri kampanya durduramaz');
SELECT t.ok((SELECT count(*) FROM campaigns) = 0, 'müşteri kampanya tablosunu okuyamaz');
RESET ROLE;

SELECT t.login(NULL); SET ROLE anon;
SELECT t.ok((SELECT final_price FROM public.business_service_prices('00000000-0000-0000-0000-0000000000b1') WHERE service_id = '00000000-0000-0000-0000-00000000d001') = 800,
  'ziyaretçi profilde Ombre 1000 → 800 görür');
SELECT t.ok((SELECT final_price FROM public.business_service_prices('00000000-0000-0000-0000-0000000000b1') WHERE service_id = '00000000-0000-0000-0000-00000000d003') = 500,
  'diğer kategorideki Saç Kesimi 500 olarak kalır');
SELECT t.ok((SELECT campaign_name FROM public.business_service_prices('00000000-0000-0000-0000-0000000000b1') WHERE service_id = '00000000-0000-0000-0000-00000000d001') = 'Kış indirimi',
  'planlanmış %50 kampanya henüz uygulanmaz, aktif kampanya adı döner');
RESET ROLE;

SELECT t.login('00000000-0000-0000-0000-0000000000c1'); SET ROLE authenticated;
SELECT t.err($$SELECT public.create_appointment('00000000-0000-0000-0000-00000000d001', '00000000-0000-0000-0000-0000000000e1', (SELECT ts FROM t.slot WHERE n=0), '', 1000)$$,
  'VEYRA_INVALID_STATE_PRICE_CHANGED', 'müşterinin gördüğü tutar sunucudan farklıysa randevu oluşmaz');
SELECT public.create_appointment('00000000-0000-0000-0000-00000000d001', '00000000-0000-0000-0000-0000000000e1', (SELECT ts FROM t.slot WHERE n=0), '', 800) AS appt1 \gset
SELECT t.ok((SELECT total_price = 800 AND list_price = 1000 AND discount_amount = 200 AND deposit_amount = 160 AND remaining_amount = 640
             AND campaign_name = 'Kış indirimi' AND campaign_funded_by = 'business' AND service_fee = 0 AND status = 'pending_payment'
             FROM appointments WHERE id = :'appt1'), 'randevu: liste 1000, indirim 200, toplam 800, kapora 160 (sunucu hesabı)');
SELECT t.ok((SELECT amount FROM payments WHERE appointment_id = :'appt1') = 160, 'ödeme satırı indirimli kapora (160)');
SELECT t.ok((public.prepare_payment(:'appt1') ->> 'changed')::boolean = false, 'ödeme başlarken kampanya geçerli: tutar değişmedi');
-- Old app: 4 named arguments still work.
SELECT public.create_appointment(p_service => '00000000-0000-0000-0000-00000000d003', p_employee => '00000000-0000-0000-0000-0000000000e1',
  p_starts_at => (SELECT ts FROM t.slot WHERE n=1), p_note => '') AS appt_kesim \gset
SELECT t.ok((SELECT total_price = 500 AND discount_amount = 0 AND campaign_id IS NULL FROM appointments WHERE id = :'appt_kesim'),
  'eski uygulama çağrısı (4 parametre) çalışır; Kesim indirimsiz 500');
SELECT public.record_sale_consent(:'appt1', '2026-11-20', 'tr');
SELECT t.ok((SELECT list_price = 1000 AND discount_amount = 200 AND campaign_name = 'Kış indirimi' FROM sale_consents WHERE appointment_id = :'appt1'),
  'satış onayı kampanya bilgisini saklar');
SELECT t.ok(public.pay_deposit(:'appt1', '4242', 'Test', 160) IN ('confirmed', 'pending_approval'), 'test ödemesi 160 TL ile tamamlandı');
RESET ROLE;

\echo '=== Kampanya bitince/düzenlenince eski randevu aynı kalır; ödeme anında yeniden doğrulama'
SELECT t.login('00000000-0000-0000-0000-0000000000c1'); SET ROLE authenticated;
SELECT public.create_appointment('00000000-0000-0000-0000-00000000d002', '00000000-0000-0000-0000-0000000000e1', (SELECT ts FROM t.slot WHERE n=2), '', 800) AS appt2 \gset
SELECT public.record_sale_consent(:'appt2', '2026-11-20', 'tr');
RESET ROLE;
SELECT t.login('00000000-0000-0000-0000-0000000000a1'); SET ROLE authenticated;
SELECT public.set_campaign_status(:'camp1', 'stopped');
RESET ROLE;
SELECT t.login('00000000-0000-0000-0000-0000000000c1'); SET ROLE authenticated;
SELECT t.ok(public.pay_deposit(:'appt2', '4242', 'Test', 160) = 'price_changed', 'kampanya durduruldu: ödeme yapılmaz, price_changed döner');
SELECT t.ok((SELECT total_price = 1000 AND discount_amount = 0 AND deposit_amount = 200 AND campaign_id IS NULL FROM appointments WHERE id = :'appt2'),
  'bekleyen randevu yeni tutara (1000 / kapora 200) güncellendi');
SELECT t.ok(NOT EXISTS (SELECT 1 FROM sale_consents WHERE appointment_id = :'appt2'), 'eski satış onayı silindi (yeniden onay gerekir)');
SELECT t.ok(public.pay_deposit(:'appt2', '4242', 'Test', 200) IN ('confirmed', 'pending_approval'), 'müşteri yeni tutarı onaylayınca ödeme alındı');
SELECT t.ok((SELECT total_price = 800 AND discount_amount = 200 AND campaign_name = 'Kış indirimi' FROM appointments WHERE id = :'appt1'),
  'ödenmiş eski randevu kampanya durdurulsa da 800 / 200 indirim olarak görünür');
RESET ROLE;

\echo '=== En yüksek indirim kuralı, platform kampanyası, sıfırın altına inmeme'
SELECT t.login('00000000-0000-0000-0000-0000000000ad'); SET ROLE authenticated;
SELECT public.set_campaign_status(:'camp1', 'active');
SELECT public.admin_save_campaign(NULL, 'platform', NULL, 'Rango Haftası', now(), now() + interval '2 days', 'percentage', 25, 'all') AS camp_platform \gset
SELECT t.err($$SELECT public.admin_save_campaign(NULL, 'selected', ARRAY['00000000-0000-0000-0000-0000000000b1'::uuid], 'Kategori çoklu', now(), now() + interval '1 day', 'percentage', 10, 'category', '00000000-0000-0000-0000-00000000ca01')$$,
  'VEYRA_INVALID_INPUT', 'çoklu işletme kampanyasında kategori kapsamı reddedilir');
SELECT public.admin_save_campaign(NULL, 'selected', ARRAY['00000000-0000-0000-0000-0000000000b2'::uuid], 'Seçili işletme', now(), now() + interval '2 days', 'fixed', 5000, 'all') AS camp_sel \gset
RESET ROLE;
SELECT t.login(NULL); SET ROLE anon;
SELECT t.ok((SELECT final_price = 750 AND campaign_name = 'Rango Haftası' AND funded_by = 'platform' FROM public.business_service_prices('00000000-0000-0000-0000-0000000000b1') WHERE service_id = '00000000-0000-0000-0000-00000000d001'),
  '%20 (işletme) ve %25 (Rango) çakışınca yalnızca en yüksek indirim uygulanır: 750');
SELECT t.ok((SELECT final_price = 0 AND discount_amount = 1000 FROM public.business_service_prices('00000000-0000-0000-0000-0000000000b2') WHERE service_id = '00000000-0000-0000-0000-00000000d004'),
  '5000 TL sabit indirim 1000 TL hizmeti 0 TL yapar, eksiye düşmez');
RESET ROLE;
SELECT t.login('00000000-0000-0000-0000-0000000000a2'); SET ROLE authenticated;
SELECT t.ok((SELECT count(*) FROM campaigns WHERE id = :'camp_sel') = 1, 'seçili işletme sahibi Rango kampanyasını görür');
SELECT t.ok((SELECT count(*) FROM campaigns WHERE id = :'camp1') = 0, 'başka işletmenin kampanyasını göremez');
SELECT t.err($$SELECT public.set_campaign_status('$$ || :'camp_sel' || $$', 'stopped')$$, 'VEYRA_FORBIDDEN', 'işletme Rango kampanyasını durduramaz');
RESET ROLE;

\echo '=== PayTR: fiyat değişince onay, sipariş anlık görüntüsü, komisyon (Rango katkısı)'
UPDATE platform_settings SET payment_mode = 'live', payment_provider = 'paytr', paytr_test_mode = true WHERE id = 1;
SELECT t.login('00000000-0000-0000-0000-0000000000c2'); SET ROLE authenticated;
SELECT public.create_appointment('00000000-0000-0000-0000-00000000d001', '00000000-0000-0000-0000-0000000000e1', (SELECT ts FROM t.slot WHERE n=3), '', 750) AS appt3 \gset
SELECT public.record_sale_consent(:'appt3', '2026-11-20', 'tr');
RESET ROLE;
SET ROLE service_role;
SELECT t.ok((public.paytr_begin_order('00000000-0000-0000-0000-0000000000c2', :'appt3', 'RGTESTX001', 15000, 800) ->> 'error') = 'VEYRA_INVALID_STATE_PRICE_CHANGED',
  'gösterilen toplam (800) sunucudakiyle (750) tutmazsa ödeme başlamaz (kapora aynı olsa bile)');
SELECT public.paytr_begin_order('00000000-0000-0000-0000-0000000000c2', :'appt3', 'RGTEST0001', 15000, 750) AS o1 \gset
SELECT t.ok((:'o1'::jsonb ->> 'amount_kurus')::int = 15000, 'PayTR siparişi 150,00 TL (750 x %20)');
RESET ROLE;
-- Admin stops the platform campaign while the customer is still on the payment page.
SELECT t.login('00000000-0000-0000-0000-0000000000ad'); SET ROLE authenticated;
SELECT public.set_campaign_status(:'camp_platform', 'stopped');
RESET ROLE;
UPDATE private.paytr_orders SET created_at = now() - interval '1 minute';
SET ROLE service_role;
SELECT public.paytr_begin_order('00000000-0000-0000-0000-0000000000c2', :'appt3', 'RGTEST0002', 15000) AS o2 \gset
SELECT t.ok(:'o2'::jsonb ->> 'error' = 'VEYRA_INVALID_STATE_PRICE_CHANGED' AND (:'o2'::jsonb ->> 'total_price')::numeric = 800,
  'kampanya bitti: yeni sipariş açılmaz, yeni toplam (800) müşteriye döner');
RESET ROLE;
SELECT t.ok(NOT EXISTS (SELECT 1 FROM private.paytr_orders WHERE merchant_oid = 'RGTEST0002'), 'onaysız yeni tutarla sipariş kaydı yok');
SELECT t.ok(NOT EXISTS (SELECT 1 FROM sale_consents WHERE appointment_id = :'appt3'), 'tutar değişince eski satış onayı geçersiz (yeniden onay gerekir)');
SET ROLE service_role;
-- The first order (opened at 150 TL) is paid anyway: the booking keeps what the customer paid for.
SELECT t.ok(public.paytr_apply_callback('RGTEST0001', true, 15000, NULL, true) = 'paid', 'ilk sipariş ödendi');
SELECT t.ok((SELECT total_price = 750 AND deposit_amount = 150 AND campaign_funded_by = 'platform' FROM appointments WHERE id = :'appt3'),
  'randevu ödenen siparişin tutarlarına (750/150, Rango kampanyası) sabitlendi');
SELECT t.ok((SELECT total_price = 750 AND deposit_amount = 150 AND discount_amount = 250 FROM sale_consents WHERE appointment_id = :'appt3'),
  'ödenen siparişin satış onayı (750/150) geri yüklendi: PayTR delili kaybolmaz');
SELECT t.ok(public.paytr_apply_callback('RGTEST0001', true, 15000, NULL, true) = 'duplicate', 'tekrarlanan bildirim: duplicate');
RESET ROLE;
SELECT t.ok((SELECT count(*) FROM appointment_conversations WHERE appointment_id = :'appt3') = 1, 'tekrarlanan bildirime rağmen tek sohbet');

-- Commission when the business completes the visit.
UPDATE appointments SET starts_at = now() - interval '2 hours', ends_at = now() - interval '1 hour', status = 'confirmed' WHERE id = :'appt3';
SELECT t.login('00000000-0000-0000-0000-0000000000a1'); SET ROLE authenticated;
SELECT public.business_update_appointment(:'appt3', 'complete', '');
RESET ROLE;
SELECT t.ok((SELECT total_amount = 1000 AND commission_amount = 100 AND platform_discount_amount = 250 AND platform_discount_status = 'pending'
             FROM commission_records WHERE appointment_id = :'appt3'),
  'Rango kampanyası: komisyon liste fiyatından (1000 x %10 = 100), 250 TL Rango katkısı bekliyor, hakedişten düşülmedi');

\echo '=== Ödeme sırasında %100 kampanya başlarsa randevu kaporasız onaylanır; eski uygulama çağrıları'
UPDATE platform_settings SET payment_mode = 'test' WHERE id = 1;
SELECT t.login('00000000-0000-0000-0000-0000000000c2'); SET ROLE authenticated;
SELECT public.create_appointment('00000000-0000-0000-0000-00000000d003', '00000000-0000-0000-0000-0000000000e1', (SELECT ts FROM t.slot WHERE n=6), '', 500) AS appt_free \gset
RESET ROLE;
SELECT t.login('00000000-0000-0000-0000-0000000000a1'); SET ROLE authenticated;
SELECT public.save_campaign('00000000-0000-0000-0000-0000000000b1', NULL, 'Ücretsiz kesim', now(), now() + interval '1 day',
  'percentage', 100, 'services', NULL, ARRAY['00000000-0000-0000-0000-00000000d003'::uuid]) AS camp_free \gset
RESET ROLE;
SELECT t.login('00000000-0000-0000-0000-0000000000c2'); SET ROLE authenticated;
-- Old app: 3 named arguments, no expected amount.
SELECT t.ok(public.pay_deposit(p_appointment => :'appt_free', p_card_last4 => '4242', p_card_brand => 'Test') IN ('confirmed', 'pending_approval'),
  'eski uygulamanın 3 parametreli pay_deposit çağrısı çalışır; ücretsiz olan randevu onaylandı');
SELECT t.ok((SELECT total_price = 0 AND deposit_amount = 0 AND discount_amount = 500 FROM appointments WHERE id = :'appt_free'), 'ücretsiz randevu: toplam 0, indirim 500');
SELECT t.ok(NOT EXISTS (SELECT 1 FROM appointment_conversations WHERE appointment_id = :'appt_free'), 'ödeme olmadığı için sohbet açılmadı (kaporasız)');
RESET ROLE;
SELECT t.login('00000000-0000-0000-0000-0000000000a1'); SET ROLE authenticated;
SELECT public.set_campaign_status(:'camp_free', 'stopped');
RESET ROLE;
SET ROLE service_role;
SELECT t.ok(public.paytr_apply_callback('UNKNOWNOID1', true, 100, NULL) = 'unknown_order', 'eski 4 parametreli paytr_apply_callback sarmalayıcısı çalışır');
RESET ROLE;
UPDATE platform_settings SET payment_mode = 'live' WHERE id = 1;

\echo '=== Senaryo 2: 120 hizmet toplu kategori taşıma'
INSERT INTO services (business_id, name, price, duration_minutes)
SELECT '00000000-0000-0000-0000-0000000000b1', 'Hizmet ' || g, 100 + g, 30 FROM generate_series(1, 117) g;
UPDATE services SET name = 'Ombre Bakım' WHERE name = 'Hizmet 117';
INSERT INTO employee_services SELECT '00000000-0000-0000-0000-0000000000e1', id FROM services WHERE name LIKE 'Hizmet %' OR name = 'Ombre Bakım';
SELECT t.login('00000000-0000-0000-0000-0000000000a1'); SET ROLE authenticated;
SELECT public.save_service_category('00000000-0000-0000-0000-0000000000b1', NULL, 'Bakım') AS cat_bakim \gset
SELECT t.err($$SELECT public.save_service_category('00000000-0000-0000-0000-0000000000b1', NULL, 'bakım')$$, 'VEYRA_INVALID_INPUT', 'aynı adlı kategori engellenir');
SELECT t.ok(public.assign_services_category('00000000-0000-0000-0000-0000000000b1',
  ARRAY(SELECT id FROM services WHERE business_id = '00000000-0000-0000-0000-0000000000b1' AND category_id IS NULL), :'cat_bakim') = 117,
  '117 hizmet tek işlemde Bakım kategorisine taşındı');
SELECT t.ok((SELECT count(*) FROM services WHERE business_id = '00000000-0000-0000-0000-0000000000b1') = 120, 'işletmede 120 hizmet var');
SELECT t.err($$SELECT public.assign_services_category('00000000-0000-0000-0000-0000000000b1', ARRAY['00000000-0000-0000-0000-00000000d004'::uuid], NULL)$$,
  'VEYRA_NOT_FOUND', 'başka işletmenin hizmeti taşınamaz');
SELECT public.reorder_service_categories('00000000-0000-0000-0000-0000000000b1', ARRAY[:'cat_bakim'::uuid, '00000000-0000-0000-0000-00000000ca02', '00000000-0000-0000-0000-00000000ca01']);
SELECT t.ok((SELECT sort_order FROM service_categories WHERE id = :'cat_bakim') = 0, 'kategori sıralaması güncellendi');
SELECT public.save_service_category('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-00000000ca02', 'Kesim & Fön');
SELECT public.delete_service_category('00000000-0000-0000-0000-00000000ca02');
SELECT t.ok((SELECT is_active AND category_id IS NULL FROM services WHERE id = '00000000-0000-0000-0000-00000000d003'),
  'kategori silinince hizmet silinmez, kategorisiz kalır');
RESET ROLE;
SELECT t.login('00000000-0000-0000-0000-0000000000c1'); SET ROLE authenticated;
SELECT t.err($$SELECT public.save_service_category('00000000-0000-0000-0000-0000000000b1', NULL, 'Hack')$$, 'VEYRA_FORBIDDEN', 'müşteri kategori oluşturamaz');
DO $$ BEGIN UPDATE services SET category_id = NULL WHERE business_id = '00000000-0000-0000-0000-0000000000b1';
EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;
RESET ROLE;
SELECT t.ok((SELECT count(*) FROM services WHERE category_id = :'cat_bakim') = 117, 'müşteri güncellemesi hiçbir satırı değiştirmedi');
SELECT t.login(NULL); SET ROLE anon;
SELECT t.ok((SELECT count(*) FROM service_categories WHERE business_id = '00000000-0000-0000-0000-0000000000b1') = 2, 'ziyaretçi kategori başlıklarını okur');
SELECT t.ok((SELECT count(*) FROM services WHERE business_id = '00000000-0000-0000-0000-0000000000b1' AND lower(name) LIKE '%ombre%') = 2,
  '"ombre" araması tüm kategorilerde 2 hizmet bulur');
RESET ROLE;
SELECT t.login('00000000-0000-0000-0000-0000000000c1'); SET ROLE authenticated;
SELECT public.create_appointment((SELECT id FROM services WHERE name = 'Ombre Bakım'), '00000000-0000-0000-0000-0000000000e1', (SELECT ts FROM t.slot WHERE n=4), '', NULL) AS appt_search \gset
SELECT t.ok((SELECT service_name FROM appointments WHERE id = :'appt_search') = 'Ombre Bakım', 'aramayla bulunan hizmetten randevu oluştu');
RESET ROLE;

\echo '=== Senaryo 3: ödeme sonrası mesajlaşma'
SELECT t.ok((SELECT count(*) FROM appointment_conversations WHERE appointment_id = :'appt1') = 1, 'ödenen randevuda sohbet açıldı');
SELECT t.ok(NOT EXISTS (SELECT 1 FROM appointment_conversations WHERE appointment_id = :'appt_kesim'), 'ödeme bekleyen randevuda sohbet yok');
SELECT t.login('00000000-0000-0000-0000-0000000000c1'); SET ROLE authenticated;
SELECT t.err($$SELECT public.send_appointment_message('$$ || :'appt_kesim' || $$', 'Merhaba')$$, 'VEYRA_CHAT_CLOSED', 'ödeme beklerken mesaj gönderilemez');
SELECT public.send_appointment_message(:'appt1', 'Merhaba, saat 10:30 olabilir mi?');
SELECT t.ok((public.appointment_chat_info(:'appt1') ->> 'title') = 'Işıl Güzellik', 'sohbet başlığı işletme profil adı');
SELECT t.ok(public.appointment_chat_info(:'appt1')::text NOT LIKE '%532%' AND public.appointment_chat_info(:'appt1')::text NOT LIKE '%phone%',
  'sohbet bilgisinde işletme telefonu yok');
SELECT t.ok((public.appointment_chat_info(:'appt1') ->> 'service_name') = 'Ombre', 'sohbet ekranı hizmeti gösterir');
RESET ROLE;
SELECT t.login('00000000-0000-0000-0000-0000000000a1'); SET ROLE authenticated;
SELECT t.ok((SELECT unread FROM public.unread_message_counts() WHERE appointment_id = :'appt1') = 1, 'işletmede 1 okunmamış mesaj');
SELECT t.ok((SELECT link FROM notifications WHERE user_id = auth.uid() AND type = 'appointment_message' ORDER BY created_at DESC LIMIT 1)
  = '/isletme/randevular?randevu=' || :'appt1', 'işletme bildirimi ilgili randevuyu açar');
SELECT public.mark_appointment_messages_read(:'appt1');
SELECT public.send_appointment_message(:'appt1', 'Olur, 10:30 için randevu güncelleme ekranından değiştirebilirsiniz.');
RESET ROLE;
SELECT t.login('00000000-0000-0000-0000-0000000000c1'); SET ROLE authenticated;
SELECT t.ok((SELECT count(*) FROM appointment_messages WHERE appointment_id = :'appt1') = 2, 'müşteri (web) aynı geçmişi görür: 2 mesaj');
SELECT t.ok((SELECT unread FROM public.unread_message_counts() WHERE appointment_id = :'appt1') = 1, 'müşteride 1 okunmamış yanıt');
SELECT t.ok((SELECT link FROM notifications WHERE user_id = auth.uid() AND type = 'appointment_message' ORDER BY created_at DESC LIMIT 1)
  = '/randevularim?randevu=' || :'appt1' || '&mesaj=1', 'müşteri bildirimi sohbeti açar');
SELECT t.ok((SELECT string_agg(coalesce(body,'') || coalesce(link,''), ' ') FROM notifications WHERE user_id = auth.uid()) NOT LIKE '%532 111%',
  'müşteri bildirimlerinde işletme telefonu yok');
RESET ROLE;
SELECT t.login('00000000-0000-0000-0000-0000000000c2'); SET ROLE authenticated;
SELECT t.ok((SELECT count(*) FROM appointment_messages WHERE appointment_id = :'appt1') = 0, 'başka müşteri sohbet bağlantısıyla mesajları okuyamaz');
SELECT t.err($$SELECT public.appointment_chat_info('$$ || :'appt1' || $$')$$, 'VEYRA_NOT_FOUND', 'başka müşteri sohbet bilgisini alamaz');
SELECT t.err($$SELECT public.send_appointment_message('$$ || :'appt1' || $$', 'sızma')$$, 'VEYRA_NOT_FOUND', 'başka müşteri mesaj gönderemez');
SELECT t.ok((SELECT count(*) FROM appointment_conversations WHERE appointment_id = :'appt1') = 0, 'başka müşteri sohbet kaydını göremez');
RESET ROLE;
SELECT t.login('00000000-0000-0000-0000-0000000000ad'); SET ROLE authenticated;
SELECT t.ok((SELECT count(*) FROM appointment_messages) = 0, 'yönetici mesaj içeriğini doğrudan okuyamaz');
RESET ROLE;
-- A failed PayTR payment never opens a chat.
SELECT t.login('00000000-0000-0000-0000-0000000000c2'); SET ROLE authenticated;
SELECT public.create_appointment('00000000-0000-0000-0000-00000000d003', '00000000-0000-0000-0000-0000000000e1', (SELECT ts FROM t.slot WHERE n=5), '', 500) AS appt_fail \gset
RESET ROLE;
SET ROLE service_role;
SELECT (public.paytr_begin_order('00000000-0000-0000-0000-0000000000c2', :'appt_fail', 'RGFAIL0001') ->> 'amount_kurus') AS fk \gset
SELECT t.ok(public.paytr_apply_callback('RGFAIL0001', false, 10000, 'kart reddedildi', true) = 'failed', 'başarısız ödeme');
RESET ROLE;
SELECT t.ok(NOT EXISTS (SELECT 1 FROM appointment_conversations WHERE appointment_id = :'appt_fail'), 'başarısız ödemede sohbet açılmadı');

\echo '=== Senaryo 4: Google / Apple girişi'
INSERT INTO auth.users (id, email, raw_user_meta_data, raw_app_meta_data, email_confirmed_at) VALUES
 ('00000000-0000-0000-0000-00000000f001', 'yeni@gmail.com', '{"name":"Google Kullanıcı","account_type":"business","email_verified":true}', '{"provider":"google","providers":["google"]}', now()),
 ('00000000-0000-0000-0000-00000000f002', 'x7k2abc@privaterelay.appleid.com', '{"email_verified":true,"is_private_email":true}', '{"provider":"apple","providers":["apple"]}', now());
INSERT INTO auth.identities (provider_id, user_id, identity_data, provider) VALUES
 ('google-sub-1', '00000000-0000-0000-0000-00000000f001', '{"email":"yeni@gmail.com"}', 'google'),
 ('apple-sub-1', '00000000-0000-0000-0000-00000000f002', '{"email":"x7k2abc@privaterelay.appleid.com"}', 'apple');
SELECT t.ok((SELECT role = 'customer' AND full_name = 'Google Kullanıcı' FROM profiles WHERE id = '00000000-0000-0000-0000-00000000f001'),
  'Google ile ilk giriş: müşteri hesabı otomatik oluştu (metaveride business olsa da)');
SELECT t.ok((SELECT role = 'customer' AND email = 'x7k2abc@privaterelay.appleid.com' FROM profiles WHERE id = '00000000-0000-0000-0000-00000000f002'),
  'Apple "E-postamı Gizle": röle adresiyle müşteri hesabı');
-- Existing password account with the same e-mail: no silent auto-link.
INSERT INTO auth.identities (provider_id, user_id, identity_data, provider) VALUES
 ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000c1', '{"email":"cust1@example.com"}', 'email');
SELECT t.err($$INSERT INTO auth.identities (provider_id, user_id, identity_data, provider) VALUES ('google-sub-c1', '00000000-0000-0000-0000-0000000000c1', '{"email":"cust1@example.com"}', 'google')$$,
  'VEYRA_IDENTITY_LINK_REQUIRED', 'aynı e-postalı şifreli hesaba otomatik bağlama reddedilir');
SELECT t.login('00000000-0000-0000-0000-0000000000c1'); SET ROLE authenticated;
-- Password session (attacker who pre-registered the address knows the password): refused.
SELECT set_config('request.jwt.claims', jsonb_set(current_setting('request.jwt.claims')::jsonb, '{amr}',
  jsonb_build_array(jsonb_build_object('method', 'password', 'timestamp', extract(epoch FROM now())::bigint)))::text, false);
SELECT t.err($$SELECT public.begin_identity_link('google')$$, 'VEYRA_EMAIL_PROOF_REQUIRED', 'şifreyle açılmış oturum bağlama niyeti bildiremez');
-- E-mail code older than 10 minutes: refused.
SELECT set_config('request.jwt.claims', jsonb_set(current_setting('request.jwt.claims')::jsonb, '{amr}',
  jsonb_build_array(jsonb_build_object('method', 'otp', 'timestamp', extract(epoch FROM now() - interval '11 minutes')::bigint)))::text, false);
SELECT t.err($$SELECT public.begin_identity_link('google')$$, 'VEYRA_EMAIL_PROOF_REQUIRED', 'eski e-posta kodu yetmez');
-- Fresh e-mail code (verifyOtp → amr otp): allowed.
SELECT set_config('request.jwt.claims', jsonb_set(current_setting('request.jwt.claims')::jsonb, '{amr}',
  jsonb_build_array(jsonb_build_object('method', 'otp', 'timestamp', floor(extract(epoch FROM now()))::bigint)))::text, false);
-- E-mail changed after the code: the old proof does not count, and existing intents are void.
SELECT public.begin_identity_link('google');
RESET ROLE;
UPDATE auth.users SET email = 'baska@example.com' WHERE id = '00000000-0000-0000-0000-0000000000c1';
SELECT t.ok(NOT EXISTS (SELECT 1 FROM private.identity_link_intents WHERE user_id = '00000000-0000-0000-0000-0000000000c1'),
  'e-posta değişince bekleyen bağlama izni silinir');
SET ROLE authenticated;
SELECT t.err($$SELECT public.begin_identity_link('google')$$, 'VEYRA_EMAIL_PROOF_REQUIRED', 'eski adres için alınan kod yeni adreste geçmez');
RESET ROLE;
UPDATE auth.users SET email = 'cust1@example.com' WHERE id = '00000000-0000-0000-0000-0000000000c1';
SELECT pg_sleep(1.1);
SET ROLE authenticated;
SELECT set_config('request.jwt.claims', jsonb_set(current_setting('request.jwt.claims')::jsonb, '{amr}',
  jsonb_build_array(jsonb_build_object('method', 'otp', 'timestamp', ceil(extract(epoch FROM now()))::bigint + 1)))::text, false);
SELECT public.begin_identity_link('google');
RESET ROLE;
INSERT INTO auth.identities (provider_id, user_id, identity_data, provider) VALUES ('google-sub-c1', '00000000-0000-0000-0000-0000000000c1', '{"email":"cust1@example.com"}', 'google');
SELECT t.ok((SELECT count(*) FROM auth.identities WHERE user_id = '00000000-0000-0000-0000-0000000000c1') = 2,
  'e-posta koduyla doğrulanan sahip niyet bildirince Google kimliği aynı hesaba bağlandı (randevular korunur)');
SELECT t.ok((SELECT count(*) FROM private.identity_link_intents) = 0, 'bağlama niyeti tek kullanımlık');
SELECT t.err($$INSERT INTO auth.identities (provider_id, user_id, identity_data, provider) VALUES ('apple-sub-c1', '00000000-0000-0000-0000-0000000000c1', '{}', 'apple')$$,
  'VEYRA_IDENTITY_LINK_REQUIRED', 'niyet kullanıldıktan sonra yeni bağlama yine reddedilir');
INSERT INTO auth.identities (provider_id, user_id, identity_data, provider) VALUES
 ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1', '{"email":"owner@example.com"}', 'email');
SELECT t.login('00000000-0000-0000-0000-0000000000a1'); SET ROLE authenticated;
SELECT t.err($$SELECT public.begin_identity_link('google')$$, 'VEYRA_CUSTOMER_ONLY', 'işletme hesabına sosyal giriş bağlanamaz');
RESET ROLE;
SELECT t.ok((SELECT count(*) FROM appointments WHERE customer_id = '00000000-0000-0000-0000-0000000000c1') >= 3,
  'bağlanan hesap önceki randevularını korur');

\echo '=== İnceleme düzeltmeleri: silinen hizmet, Rango kampanyasında fiyat şişirme'
UPDATE platform_settings SET payment_mode = 'test' WHERE id = 1;
INSERT INTO services (id, business_id, name, price, duration_minutes) VALUES
 ('00000000-0000-0000-0000-00000000d0f1', '00000000-0000-0000-0000-0000000000b1', 'Geçici hizmet', 300, 30);
INSERT INTO employee_services (employee_id, service_id) VALUES ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-00000000d0f1');
SELECT t.login('00000000-0000-0000-0000-0000000000c2'); SET ROLE authenticated;
SELECT public.create_appointment('00000000-0000-0000-0000-00000000d0f1', '00000000-0000-0000-0000-0000000000e1', (SELECT ts FROM t.slot WHERE n=8), '', NULL) AS appt_del \gset
RESET ROLE;
DELETE FROM services WHERE id = '00000000-0000-0000-0000-00000000d0f1';
SELECT t.login('00000000-0000-0000-0000-0000000000c2'); SET ROLE authenticated;
SELECT t.ok((public.prepare_payment(:'appt_del') ->> 'changed')::boolean = false, 'hizmeti silinen bekleyen randevu: fiyat aynen korunur');
SELECT t.ok(public.pay_deposit(:'appt_del', '4242', 'Test') IN ('confirmed', 'pending_approval'), 'hizmeti silinen randevunun kaporası ödenebilir (eski çağrı)');
RESET ROLE;
-- Rango campaign: the owner raises the price afterwards; Rango's share stays on the price at campaign time.
SELECT t.login('00000000-0000-0000-0000-0000000000ad'); SET ROLE authenticated;
SELECT public.set_campaign_status(:'camp_sel', 'stopped');
SELECT public.admin_save_campaign(NULL, 'selected', ARRAY['00000000-0000-0000-0000-0000000000b2'::uuid], 'Rango %50', now(), now() + interval '1 day', 'percentage', 50, 'all') AS camp_half \gset
RESET ROLE;
UPDATE services SET price = price * 2 WHERE id = '00000000-0000-0000-0000-00000000d004';
SELECT t.login(NULL); SET ROLE anon;
SELECT t.ok((SELECT list_price = 2000 AND discount_amount = 500 AND final_price = 1500 FROM public.business_service_prices('00000000-0000-0000-0000-0000000000b2')
             WHERE service_id = '00000000-0000-0000-0000-00000000d004' AND campaign_id = :'camp_half'),
  'Rango kampanyasından sonra fiyat 1000 → 2000 yapılınca Rango indirimi kampanya anındaki fiyattan (500) hesaplanır');
RESET ROLE;
INSERT INTO services (id, business_id, name, price, duration_minutes) VALUES
 ('00000000-0000-0000-0000-00000000d0f2', '00000000-0000-0000-0000-0000000000b2', 'Yeni hizmet', 400, 30);
SELECT t.ok((SELECT price = 400 FROM private.campaign_price_basis WHERE campaign_id = :'camp_half' AND service_id = '00000000-0000-0000-0000-00000000d0f2'),
  'kampanya sürerken eklenen hizmetin fiyatı da kayda geçer');

\echo '=== Çalışmalarımız: işletmelerin iş fotoğrafları'
SELECT t.login('00000000-0000-0000-0000-0000000000a1'); SET ROLE authenticated;
INSERT INTO business_works (business_id, image_url, caption) VALUES ('00000000-0000-0000-0000-0000000000b1', 'https://proj.supabase.co/storage/v1/object/public/business-media/00000000-0000-0000-0000-0000000000b1/work-1-abc123.jpg', 'Ombre');
SELECT t.ok((SELECT count(*) = 1 FROM business_works WHERE business_id = '00000000-0000-0000-0000-0000000000b1'), 'sahip kendi işletmesine iş fotoğrafı ekler');
SELECT t.err($q$INSERT INTO business_works (business_id, image_url) VALUES ('00000000-0000-0000-0000-0000000000b2', 'https://proj.supabase.co/storage/v1/object/public/business-media/00000000-0000-0000-0000-0000000000b2/work-1-abc123.jpg')$q$, 'row-level security', 'başka işletmeye iş fotoğrafı eklenemez');
SELECT t.err($q$INSERT INTO business_works (business_id, image_url) VALUES ('00000000-0000-0000-0000-0000000000b1', 'https://evil.example/work-1-abc123.jpg')$q$, 'business_works_image_in_own_folder', 'dış adresteki görsel kabul edilmez');
SELECT t.err($q$INSERT INTO business_works (business_id, image_url) VALUES ('00000000-0000-0000-0000-0000000000b1', 'https://proj.supabase.co/storage/v1/object/public/business-media/00000000-0000-0000-0000-0000000000b2/work-1-abc123.jpg')$q$, 'business_works_image_in_own_folder', 'başka işletmenin dosyası kabul edilmez');
SELECT t.err($q$INSERT INTO business_works (business_id, image_url) VALUES ('00000000-0000-0000-0000-0000000000b1', 'https://proj.supabase.co/storage/v1/object/public/business-media/00000000-0000-0000-0000-0000000000b1/cover-1-abc123.jpg')$q$, 'business_works_image_in_own_folder', 'iş fotoğrafı olmayan dosya kabul edilmez');
SELECT t.err($q$INSERT INTO business_works (business_id, image_url, caption) VALUES ('00000000-0000-0000-0000-0000000000b1', 'https://proj.supabase.co/storage/v1/object/public/business-media/00000000-0000-0000-0000-0000000000b1/work-2-abc123.jpg', repeat('a', 81))$q$, 'business_works_caption_length', 'açıklama en fazla 80 karakter');
SELECT t.err($q$UPDATE business_works SET image_url = 'https://proj.supabase.co/storage/v1/object/public/business-media/00000000-0000-0000-0000-0000000000b1/work-9-zzz999.jpg' WHERE business_id = '00000000-0000-0000-0000-0000000000b1'$q$, 'permission denied', 'eklenen görsel sonradan değiştirilemez');
UPDATE business_works SET caption = 'Ombre ve fön' WHERE business_id = '00000000-0000-0000-0000-0000000000b1';
SELECT t.ok((SELECT caption = 'Ombre ve fön' FROM business_works WHERE business_id = '00000000-0000-0000-0000-0000000000b1'), 'sahip açıklamayı düzenler');
SELECT t.login('00000000-0000-0000-0000-0000000000a2');
WITH u AS (UPDATE business_works SET caption = 'x' WHERE business_id = '00000000-0000-0000-0000-0000000000b1' RETURNING 1) SELECT t.ok((SELECT count(*) = 0 FROM u), 'başka işletme sahibi açıklamayı değiştiremez');
WITH d AS (DELETE FROM business_works WHERE business_id = '00000000-0000-0000-0000-0000000000b1' RETURNING 1) SELECT t.ok((SELECT count(*) = 0 FROM d), 'başka işletme sahibi silemez');
RESET ROLE; SELECT t.login(NULL); SET ROLE anon;
SELECT t.ok((SELECT count(*) = 1 FROM business_works WHERE business_id = '00000000-0000-0000-0000-0000000000b1'), 'onaylı işletmenin iş fotoğraflarını herkes görür');
SELECT t.err($q$INSERT INTO business_works (business_id, image_url) VALUES ('00000000-0000-0000-0000-0000000000b1', 'https://proj.supabase.co/storage/v1/object/public/business-media/00000000-0000-0000-0000-0000000000b1/work-3-abc123.jpg')$q$, 'permission denied', 'giriş yapmayan ekleyemez');
RESET ROLE;
ALTER TABLE businesses DISABLE TRIGGER USER;
UPDATE businesses SET status = 'pending' WHERE id = '00000000-0000-0000-0000-0000000000b1';
SELECT t.login(NULL); SET ROLE anon;
SELECT t.ok((SELECT count(*) = 0 FROM business_works WHERE business_id = '00000000-0000-0000-0000-0000000000b1'), 'onaylanmamış işletmenin iş fotoğrafları herkese kapalı');
RESET ROLE; SELECT t.login('00000000-0000-0000-0000-0000000000a1'); SET ROLE authenticated;
SELECT t.ok((SELECT count(*) = 1 FROM business_works WHERE business_id = '00000000-0000-0000-0000-0000000000b1'), 'sahip onay beklerken de kendi fotoğraflarını görür');
RESET ROLE;
UPDATE businesses SET status = 'approved' WHERE id = '00000000-0000-0000-0000-0000000000b1';
ALTER TABLE businesses ENABLE TRIGGER USER;
INSERT INTO business_works (business_id, image_url)
SELECT '00000000-0000-0000-0000-0000000000b1', 'https://proj.supabase.co/storage/v1/object/public/business-media/00000000-0000-0000-0000-0000000000b1/work-' || (100 + n) || '-abc123.jpg' FROM generate_series(1, 29) n;
SELECT t.login('00000000-0000-0000-0000-0000000000a1'); SET ROLE authenticated;
SELECT t.err($q$INSERT INTO business_works (business_id, image_url) VALUES ('00000000-0000-0000-0000-0000000000b1', 'https://proj.supabase.co/storage/v1/object/public/business-media/00000000-0000-0000-0000-0000000000b1/work-999-abc123.jpg')$q$, 'VEYRA_WORKS_LIMIT', 'işletme başına en fazla 30 iş fotoğrafı');
WITH d AS (DELETE FROM business_works WHERE business_id = '00000000-0000-0000-0000-0000000000b1' AND image_url LIKE '%work-101-%' RETURNING 1) SELECT t.ok((SELECT count(*) = 1 FROM d), 'sahip kendi iş fotoğrafını siler');
SELECT t.login('00000000-0000-0000-0000-0000000000ad');
WITH d AS (DELETE FROM business_works WHERE business_id = '00000000-0000-0000-0000-0000000000b1' AND image_url LIKE '%work-102-%' RETURNING 1) SELECT t.ok((SELECT count(*) = 1 FROM d), 'yönetici uygunsuz iş fotoğrafını kaldırabilir');
RESET ROLE; SELECT t.login(NULL);

\echo '=== Sepet: tek randevuda birden fazla hizmet'
\set b1 '00000000-0000-0000-0000-0000000000b1'
\set e1 '00000000-0000-0000-0000-0000000000e1'
\set e3 '00000000-0000-0000-0000-0000000000e3'
\set c3 '00000000-0000-0000-0000-0000000000c3'
\set d1 '00000000-0000-0000-0000-00000000d001'
\set d2 '00000000-0000-0000-0000-00000000d002'
\set d3 '00000000-0000-0000-0000-00000000d003'
\set d4 '00000000-0000-0000-0000-00000000d004'
INSERT INTO auth.users (id, email, raw_user_meta_data, raw_app_meta_data, email_confirmed_at) VALUES
 (:'c3', 'cust3@example.com', '{"account_type":"customer","full_name":"Sepet Müşteri","phone":"05329998855"}', '{"provider":"email"}', now());
-- A second specialist who offers only the haircut.
INSERT INTO employees (id, business_id, full_name) VALUES (:'e3', :'b1', 'Ece Usta');
INSERT INTO employee_services VALUES (:'e3', :'d3');
UPDATE campaigns SET status = 'stopped' WHERE status = 'active';
UPDATE platform_settings SET payment_mode = 'live', payment_provider = 'paytr', paytr_test_mode = true WHERE id = 1;
SELECT (ts AT TIME ZONE 'Europe/Istanbul')::date AS cart_day FROM t.slot WHERE n = 7 \gset

SELECT t.login(NULL); SET ROLE anon;
SELECT t.ok((SELECT count(*) > 0 FROM public.get_cart_slots(ARRAY[:'d1']::uuid[], :'e1', :'cart_day'))
  AND NOT EXISTS (
    (SELECT * FROM public.get_cart_slots(ARRAY[:'d1']::uuid[], :'e1', :'cart_day')
     EXCEPT SELECT * FROM public.get_available_slots(:'d1', :'e1', :'cart_day'))
    UNION ALL
    (SELECT * FROM public.get_available_slots(:'d1', :'e1', :'cart_day')
     EXCEPT SELECT * FROM public.get_cart_slots(ARRAY[:'d1']::uuid[], :'e1', :'cart_day'))),
  'tek hizmetle sepet saatleri get_available_slots ile birebir aynı');
SELECT t.ok((SELECT count(*) > 0 AND count(*) FILTER (WHERE slot_employee_id <> :'e1') = 0
             FROM public.get_cart_slots(ARRAY[:'d1', :'d3']::uuid[], NULL, :'cart_day')),
  'Ombre + Saç Kesimi: yalnızca ikisini de veren uzman listelenir');
SELECT t.ok((SELECT count(*) FILTER (WHERE slot_employee_id = :'e3') > 0 FROM public.get_cart_slots(ARRAY[:'d3']::uuid[], NULL, :'cart_day')),
  'yalnız Saç Kesimi: ikinci uzman da listelenir');
SELECT t.ok((SELECT count(*) = 0 FROM public.get_cart_slots(ARRAY[:'d1', :'d3']::uuid[], :'e3', :'cart_day')),
  'hizmetlerin hepsini vermeyen uzman için saat yok');
SELECT t.ok((SELECT count(*) = 0 FROM public.get_cart_slots(ARRAY[:'d1', :'d1']::uuid[], NULL, :'cart_day')), 'aynı hizmet iki kez: saat yok');
SELECT t.ok((SELECT count(*) = 0 FROM public.get_cart_slots(ARRAY[:'d1', :'d4']::uuid[], NULL, :'cart_day')), 'farklı işletmelerin hizmetleri: saat yok');
SELECT t.ok((SELECT max(slot_start) = (:'cart_day'::date + time '22:00') AT TIME ZONE 'Europe/Istanbul'
             FROM public.get_cart_slots(ARRAY[:'d1', :'d3']::uuid[], :'e1', :'cart_day')),
  '90 dakikalık sepetin son saati 22:00 (kapanış 23:59)');
SELECT t.err($$SELECT public.create_cart_appointment(ARRAY['00000000-0000-0000-0000-00000000d001', '00000000-0000-0000-0000-00000000d003']::uuid[], '00000000-0000-0000-0000-0000000000e1', now() + interval '8 days', '', 1500)$$,
  'permission denied for function', 'giriş yapmayan sepetle randevu alamaz');
SELECT t.err($$SELECT count(*) FROM appointment_services$$, 'permission denied', 'giriş yapmayan hizmet satırlarını okuyamaz');
RESET ROLE;

SELECT t.login(:'c3'); SET ROLE authenticated;
SELECT t.err($$SELECT public.create_cart_appointment(ARRAY['00000000-0000-0000-0000-00000000d001', '00000000-0000-0000-0000-00000000d001']::uuid[], '00000000-0000-0000-0000-0000000000e1', (SELECT ts FROM t.slot WHERE n=7), '', NULL)$$,
  'VEYRA_INVALID_INPUT', 'aynı hizmet sepete iki kez girmez');
SELECT t.err($$SELECT public.create_cart_appointment(ARRAY['00000000-0000-0000-0000-00000000d001', '00000000-0000-0000-0000-00000000d004']::uuid[], '00000000-0000-0000-0000-0000000000e1', (SELECT ts FROM t.slot WHERE n=7), '', NULL)$$,
  'VEYRA_INVALID_INPUT', 'farklı işletmelerin hizmetleri tek sepette olmaz');
SELECT t.err($$SELECT public.create_cart_appointment(ARRAY(SELECT gen_random_uuid() FROM generate_series(1, 7)), '00000000-0000-0000-0000-0000000000e1', (SELECT ts FROM t.slot WHERE n=7), '', NULL)$$,
  'VEYRA_INVALID_INPUT', 'sepette en fazla 6 hizmet olur');
SELECT t.err($$SELECT public.create_cart_appointment(ARRAY['00000000-0000-0000-0000-00000000d001', gen_random_uuid()]::uuid[], '00000000-0000-0000-0000-0000000000e1', (SELECT ts FROM t.slot WHERE n=7), '', NULL)$$,
  'VEYRA_NOT_FOUND', 'olmayan hizmetle sepet oluşmaz');
SELECT t.err($$SELECT public.create_cart_appointment(ARRAY['00000000-0000-0000-0000-00000000d001', '00000000-0000-0000-0000-00000000d003']::uuid[], '00000000-0000-0000-0000-0000000000e3', (SELECT ts FROM t.slot WHERE n=7), '', 1500)$$,
  'VEYRA_SLOT_TAKEN', 'hizmetlerin hepsini vermeyen uzmanla sepet randevusu alınmaz');
SELECT t.err($$SELECT public.create_cart_appointment(ARRAY['00000000-0000-0000-0000-00000000d001', '00000000-0000-0000-0000-00000000d003']::uuid[], '00000000-0000-0000-0000-0000000000e1', (SELECT ts FROM t.slot WHERE n=7), '', 1400)$$,
  'VEYRA_INVALID_STATE_PRICE_CHANGED', 'gösterilen toplam sunucudakiyle tutmazsa sepet randevusu oluşmaz');
SELECT public.create_cart_appointment(ARRAY[:'d1', :'d3']::uuid[], :'e1', (SELECT ts FROM t.slot WHERE n=7), 'sepet', 1500) AS cart1 \gset
SELECT t.ok((SELECT service_id = :'d1' AND service_name = 'Ombre + Saç Kesimi' AND duration_minutes = 90
               AND ends_at = starts_at + interval '90 minutes' AND list_price = 1500 AND discount_amount = 0
               AND total_price = 1500 AND deposit_amount = 300 AND remaining_amount = 1200
               AND status = 'pending_payment' AND campaign_id IS NULL
             FROM appointments WHERE id = :'cart1'),
  'sepet tek randevu olur: adlar birleşir, süre 90 dk, toplam 1500, kapora toplam üzerinden 300');
SELECT t.ok((SELECT count(*) = 2 AND sum(list_price) = 1500 AND string_agg(service_name, '|' ORDER BY sort_order) = 'Ombre|Saç Kesimi'
             FROM appointment_services WHERE appointment_id = :'cart1'), 'müşteri kendi sepet satırlarını görür');
SELECT t.ok((SELECT amount = 300 AND status = 'pending' FROM payments WHERE appointment_id = :'cart1'), 'bekleyen kapora ödemesi 300');
SELECT t.ok((SELECT count(*) FILTER (WHERE slot_start = (SELECT ts - interval '90 minutes' FROM t.slot WHERE n=7)) = 1
               AND count(*) FILTER (WHERE slot_start > (SELECT ts - interval '90 minutes' FROM t.slot WHERE n=7)
                                      AND slot_start < (SELECT ts + interval '90 minutes' FROM t.slot WHERE n=7)) = 0
               AND count(*) FILTER (WHERE slot_start = (SELECT ts + interval '90 minutes' FROM t.slot WHERE n=7)) = 1
             FROM public.get_cart_slots(ARRAY[:'d1', :'d3']::uuid[], :'e1', :'cart_day')),
  '90 dakikalık yeni sepet, dolu aralığa taşan saatleri görmez (08:30 ve 11:30 boş, arası kapalı)');
SELECT t.ok((SELECT count(*) FILTER (WHERE slot_start >= (SELECT ts FROM t.slot WHERE n=7)
                                      AND slot_start < (SELECT ts + interval '90 minutes' FROM t.slot WHERE n=7)) = 0
               AND count(*) FILTER (WHERE slot_start = (SELECT ts - interval '30 minutes' FROM t.slot WHERE n=7)) = 1
             FROM public.get_available_slots(:'d3', :'e1', :'cart_day')),
  'tek hizmet arayan da sepetin 90 dakikasını dolu görür');
SELECT t.err($$INSERT INTO appointment_services (appointment_id, sort_order, service_name, duration_minutes, list_price) SELECT id, 3, 'x', 10, 1 FROM appointments LIMIT 1$$,
  'permission denied', 'hizmet satırları istemciden yazılamaz');
SELECT t.login('00000000-0000-0000-0000-0000000000c1');
SELECT t.ok((SELECT count(*) = 0 FROM appointment_services WHERE appointment_id = :'cart1'), 'başka müşteri sepet satırlarını göremez');
SELECT t.login('00000000-0000-0000-0000-0000000000a2');
SELECT t.ok((SELECT count(*) = 0 FROM appointment_services WHERE appointment_id = :'cart1'), 'başka işletmenin sahibi göremez');
SELECT t.login('00000000-0000-0000-0000-0000000000a1');
SELECT t.ok((SELECT count(*) = 2 FROM appointment_services WHERE appointment_id = :'cart1'), 'işletme sahibi kendi randevusunun satırlarını görür');

-- Campaigns start while the cart waits for payment: the owner's 30 % on Ombre, Rango's 25 % on everything.
SELECT public.save_campaign(:'b1', NULL, 'Ombre %30', now(), now() + interval '5 days', 'percentage', 30, 'services', NULL, ARRAY[:'d1']::uuid[]) AS camp_cart_biz \gset
SELECT t.login('00000000-0000-0000-0000-0000000000ad');
SELECT public.admin_save_campaign(NULL, 'platform', NULL, 'Rango Sepet', now(), now() + interval '2 days', 'percentage', 25, 'all') AS camp_cart_rango \gset
SELECT t.login(:'c3');
SELECT public.prepare_payment(:'cart1');
SELECT t.ok((SELECT list_price = 1500 AND discount_amount = 425 AND total_price = 1075 AND deposit_amount = 215
               AND campaign_id = :'camp_cart_biz' AND campaign_funded_by = 'business'
             FROM appointments WHERE id = :'cart1'),
  'bekleyen sepet satır satır yeniden fiyatlanır: 1500 → 1075 (Ombre 300 + Saç Kesimi 125), kapora 215');
SELECT t.ok((SELECT bool_and(CASE sort_order WHEN 1 THEN discount_amount = 300 AND campaign_funded_by = 'business'
                                              ELSE discount_amount = 125 AND campaign_funded_by = 'platform' END)
             FROM appointment_services WHERE appointment_id = :'cart1'),
  'her satır kendi en iyi kampanyasını alır: Ombre işletmenin, Saç Kesimi Rangonun kampanyası');
SELECT public.record_sale_consent(:'cart1', '2026-11-20', 'tr');
RESET ROLE;
SET ROLE service_role;
SELECT public.paytr_begin_order(:'c3', :'cart1', 'RGCART0001', 21500, 1075) AS oc1 \gset
SELECT t.ok((:'oc1'::jsonb ->> 'amount_kurus')::int = 21500, 'sepet için PayTR siparişi 215,00 TL');
RESET ROLE;
SELECT t.ok((SELECT jsonb_array_length(price_snapshot -> 'lines') = 2 FROM private.paytr_orders WHERE merchant_oid = 'RGCART0001'),
  'sipariş anlık görüntüsü satır indirimlerini de saklar');
SELECT t.ok((SELECT NOT (price_snapshot ? 'lines') FROM private.paytr_orders WHERE merchant_oid = 'RGTEST0001'),
  'tek hizmetli siparişin anlık görüntüsü değişmedi');
-- Rango's campaign is stopped while the customer is on the payment page.
SELECT t.login('00000000-0000-0000-0000-0000000000ad'); SET ROLE authenticated;
SELECT public.set_campaign_status(:'camp_cart_rango', 'stopped');
RESET ROLE;
UPDATE private.paytr_orders SET created_at = now() - interval '1 minute' WHERE merchant_oid = 'RGCART0001';
SET ROLE service_role;
SELECT public.paytr_begin_order(:'c3', :'cart1', 'RGCART0002', 21500) AS oc2 \gset
SELECT t.ok(:'oc2'::jsonb ->> 'error' = 'VEYRA_INVALID_STATE_PRICE_CHANGED' AND (:'oc2'::jsonb ->> 'total_price')::numeric = 1200,
  'Rango kampanyası bitti: sepet 1200 olur, onaysız yeni sipariş açılmaz');
RESET ROLE;
SELECT t.ok((SELECT sum(discount_amount) = 300 AND count(*) FILTER (WHERE campaign_funded_by = 'platform') = 0
             FROM appointment_services WHERE appointment_id = :'cart1'), 'satırlar da yeni duruma geçti (yalnız işletme indirimi kaldı)');
SET ROLE service_role;
SELECT t.ok(public.paytr_apply_callback('RGCART0001', true, 21500, NULL, true) = 'paid', 'ilk sipariş (215 TL) yine de ödendi');
RESET ROLE;
SELECT t.ok((SELECT total_price = 1075 AND deposit_amount = 215 AND discount_amount = 425 AND status IN ('confirmed', 'pending_approval')
             FROM appointments WHERE id = :'cart1'), 'sepet randevusu ödenen siparişin tutarlarına sabitlendi');
SELECT t.ok((SELECT sum(discount_amount) = 425 AND sum(discount_amount) FILTER (WHERE campaign_funded_by = 'platform') = 125
             FROM appointment_services WHERE appointment_id = :'cart1'), 'satır indirimleri de ödenen siparişe göre geri yüklendi');
-- Commission when the visit is completed: Rango owes only the discount of its own campaign line.
UPDATE appointments SET starts_at = now() - interval '30 hours', ends_at = now() - interval '28 hours 30 minutes', status = 'confirmed' WHERE id = :'cart1';
SELECT t.login('00000000-0000-0000-0000-0000000000a1'); SET ROLE authenticated;
SELECT public.business_update_appointment(:'cart1', 'complete', '');
RESET ROLE;
SELECT t.ok((SELECT total_amount = 1200 AND commission_amount = 120 AND platform_discount_amount = 125 AND platform_discount_status = 'pending'
             FROM commission_records WHERE appointment_id = :'cart1'),
  'karma sepet: komisyon 1075 + 125 Rango katkısı = 1200 üzerinden; işletmenin kendi indirimi (300) Rango katkısı sayılmaz');

-- Rescheduling a cart looks at the total duration.
UPDATE platform_settings SET payment_mode = 'test' WHERE id = 1;
SELECT t.login(:'c3'); SET ROLE authenticated;
SELECT public.create_cart_appointment(ARRAY[:'d1', :'d2', :'d3']::uuid[], :'e1', (SELECT ts FROM t.slot WHERE n=9), '', 2200) AS cart2 \gset
SELECT t.ok((SELECT duration_minutes = 150 AND list_price = 2500 AND total_price = 2200 AND deposit_amount = 440
               AND service_name = 'Ombre + Röfle + Saç Kesimi' AND campaign_id = :'camp_cart_biz'
             FROM appointments WHERE id = :'cart2'), 'üç hizmetli sepet: 150 dk, 2500 − 300 = 2200, kapora 440');
SELECT t.ok(public.pay_deposit(:'cart2', '4242', 'Test', 440) IN ('confirmed', 'pending_approval'), 'sepet kaporası ödendi');
SELECT public.create_appointment(:'d3', :'e1', (SELECT ts + interval '4 hours' FROM t.slot WHERE n=9), '', 500) AS blocker \gset
SELECT t.err($$SELECT public.reschedule_appointment('$$ || :'cart2' || $$', '00000000-0000-0000-0000-0000000000e1', (SELECT ts + interval '2 hours' FROM t.slot WHERE n=9))$$,
  'VEYRA_SLOT_TAKEN', 'sepet ertelemesi toplam süreye bakar: 12:00 + 150 dk, 14:00teki randevuya taşar');
SELECT public.reschedule_appointment(:'cart2', :'e1', (SELECT ts + interval '90 minutes' FROM t.slot WHERE n=9));
SELECT t.ok((SELECT starts_at = (SELECT ts + interval '90 minutes' FROM t.slot WHERE n=9) AND ends_at = starts_at + interval '150 minutes'
             FROM appointments WHERE id = :'cart2'), 'sepet 11:30a ertelendi, 150 dakika sonra (14:00) biter');
RESET ROLE;
-- One of the cart's services no longer exists: like a single-service booking, it cannot be moved any more.
UPDATE appointment_services SET service_id = NULL WHERE appointment_id = :'cart2' AND sort_order = 2;
SET ROLE authenticated;
SELECT t.err($$SELECT public.reschedule_appointment('$$ || :'cart2' || $$', '00000000-0000-0000-0000-0000000000e1', (SELECT ts + interval '8 hours' FROM t.slot WHERE n=9))$$,
  'VEYRA_INVALID_STATE', 'hizmetlerinden biri silinmiş sepet ertelenemez');
SELECT public.create_cart_appointment(ARRAY[:'d3']::uuid[], :'e1', (SELECT ts + interval '6 hours' FROM t.slot WHERE n=9), '', 500) AS single1 \gset
SELECT t.ok((SELECT service_name = 'Saç Kesimi' AND duration_minutes = 30 AND total_price = 500 FROM appointments WHERE id = :'single1')
  AND NOT EXISTS (SELECT 1 FROM appointment_services WHERE appointment_id = :'single1'),
  'tek hizmetli sepet bildiğimiz randevudur: satır oluşmaz');
RESET ROLE; SELECT t.login(NULL);

\echo '=== Eğitim sektörü: kategorinin sektörü ve ders kategorileri ==='
RESET ROLE; SELECT t.login(NULL);
SELECT t.ok((SELECT sector FROM categories WHERE slug = 'kuafor') = 'guzellik', 'var olan kategoriler Güzellik ve Bakım sektöründe kalır');
SELECT t.ok((SELECT count(*) FROM categories WHERE sector = 'egitim' AND is_active) = 12, '12 ders kategorisi açık');
SELECT t.ok((SELECT count(*) FROM categories WHERE sector = 'egitim' AND (name = '' OR description = '' OR icon = '')) = 0, 'ders kategorilerinin adı, açıklaması ve simgesi dolu');
SELECT t.ok((SELECT count(DISTINCT sort_order) FROM categories WHERE sector = 'egitim') = 12
  AND (SELECT min(sort_order) FROM categories WHERE sector = 'egitim') > (SELECT max(sort_order) FROM categories WHERE sector = 'guzellik'),
  'ders kategorileri kendi sırasıyla, güzellik kategorilerinden sonra gelir');
SELECT t.err($$UPDATE categories SET sector = 'otomotiv' WHERE slug = 'kuafor'$$, 'categories_sector_check', 'bilinmeyen sektör kabul edilmez');
INSERT INTO categories (slug, name, description, icon, sort_order) VALUES ('test-sektorsuz', 'Test', '', 'sparkles', 99);
SELECT t.ok((SELECT sector FROM categories WHERE slug = 'test-sektorsuz') = 'guzellik', 'sektörü verilmeyen kategori Güzellik ve Bakım olur (eski uygulama sürümleri)');
DELETE FROM categories WHERE slug = 'test-sektorsuz';
SET ROLE anon;
SELECT t.ok((SELECT count(*) FROM categories WHERE sector = 'egitim') = 12, 'ziyaretçi ders kategorilerini okur');
RESET ROLE;
SELECT t.login('00000000-0000-0000-0000-0000000000c1'); SET ROLE authenticated;
DO $$ BEGIN UPDATE categories SET sector = 'saglik' WHERE slug = 'matematik';
EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;
RESET ROLE; SELECT t.login(NULL);
SELECT t.ok((SELECT sector FROM categories WHERE slug = 'matematik') = 'egitim', 'müşteri bir kategorinin sektörünü değiştiremez');

-- ---------------------------------------------------------------- şehre göre listeleme (81 il)
UPDATE businesses SET city = 'Antalya' WHERE id = '00000000-0000-0000-0000-0000000000b2';
SET ROLE anon;
SELECT t.ok((SELECT count(*) = 1 AND bool_and(business->>'name' = 'Diğer Salon') AND max(total_count) = 1
  FROM search_businesses(p_city := 'Antalya', p_limit := 50)), 'p_city yalnızca o şehrin işletmelerini döndürür ve sayar');
SELECT t.ok(NOT EXISTS (SELECT 1 FROM search_businesses(p_city := 'İzmir', p_limit := 50) WHERE business->>'city' <> 'İzmir'), 'İzmir aramasında başka şehir yok');
SELECT t.ok((SELECT count(*) FROM search_businesses(p_city := 'Van')) = 0, 'işletmesi olmayan şehir boş döner');
SELECT t.ok((SELECT max(total_count) FROM search_businesses(p_limit := 50)) = (SELECT max(total_count) FROM search_businesses(p_city := '', p_limit := 50)), 'boş p_city filtre uygulamaz');
-- Eski uygulama sürümleri p_city göndermeden, 12 adlı parametreyle çağırır.
SELECT t.ok(EXISTS (SELECT 1 FROM search_businesses(p_lat := 38.42, p_lng := 27.14, p_category := NULL, p_query := NULL, p_max_price := NULL, p_min_rating := NULL,
  p_gender := NULL, p_available_today := false, p_featured := false, p_sort := 'mesafe', p_limit := 24, p_offset := 0) WHERE business->>'city' = 'Antalya'), 'p_city olmadan bütün şehirler listelenir (eski sürümler)');
RESET ROLE;
SELECT t.ok((SELECT count(*) FROM pg_proc WHERE proname = 'search_businesses') = 2, 'search_businesses: yalnızca yeni public ve private sürüm kalır');
UPDATE businesses SET city = 'İzmir' WHERE id = '00000000-0000-0000-0000-0000000000b2';

-- ---------------------------------------------------------------- arama v2: hizmet fiyatı, örnek/deneme işletmeleri, gerçek müsaitlik
INSERT INTO auth.users (id, email, raw_user_meta_data, raw_app_meta_data, email_confirmed_at) VALUES
 ('00000000-0000-0000-0000-0000000000a3', 'owner3@example.com', '{"account_type":"business","full_name":"Berber Sahibi"}', '{"provider":"email"}', now()),
 ('00000000-0000-0000-0000-0000000000a4', 'owner4@example.com', '{"account_type":"business","full_name":"Kuaför Sahibi"}', '{"provider":"email"}', now()),
 ('00000000-0000-0000-0000-0000000000a5', 'owner5@example.com', '{"account_type":"business","full_name":"Boş Salon Sahibi"}', '{"provider":"email"}', now()),
 ('00000000-0000-0000-0000-0000000000a6', 'owner6@example.com', '{"account_type":"business","full_name":"Demo Sahibi"}', '{"provider":"email"}', now());
INSERT INTO businesses (id, owner_id, category_id, name, slug, status, city)
SELECT v.id::uuid, v.owner::uuid, c.id, v.name, v.slug, 'approved', 'Testili'
FROM (VALUES
  ('00000000-0000-0000-0000-0000000000b3', '00000000-0000-0000-0000-0000000000a3', 'Arama Berber', 'arama-berber'),
  ('00000000-0000-0000-0000-0000000000b4', '00000000-0000-0000-0000-0000000000a4', 'Ucuz Kuaför', 'ucuz-kuafor'),
  ('00000000-0000-0000-0000-0000000000b5', NULL, 'Örnek Berber', 'ornek-berber-test'),
  ('00000000-0000-0000-0000-0000000000b6', '00000000-0000-0000-0000-0000000000a5', 'Boş Salon', 'bos-salon'),
  ('00000000-0000-0000-0000-0000000000b7', '00000000-0000-0000-0000-0000000000a6', 'Rango Demo Kuaför', 'rango-demo-kuafor')
) v(id, owner, name, slug) CROSS JOIN categories c WHERE c.slug = 'berber';
INSERT INTO working_hours (business_id, weekday, open_time, close_time)
SELECT b, d, '09:00', '18:00' FROM unnest(ARRAY['00000000-0000-0000-0000-0000000000b3', '00000000-0000-0000-0000-0000000000b4',
  '00000000-0000-0000-0000-0000000000b5', '00000000-0000-0000-0000-0000000000b7']::uuid[]) b, generate_series(1,7) d;
INSERT INTO employees (id, business_id, full_name) VALUES
 ('00000000-0000-0000-0000-00000000e303', '00000000-0000-0000-0000-0000000000b3', 'Usta 3'),
 ('00000000-0000-0000-0000-0000000000e4', '00000000-0000-0000-0000-0000000000b4', 'Usta 4'),
 ('00000000-0000-0000-0000-0000000000e5', '00000000-0000-0000-0000-0000000000b5', 'Usta 5'),
 ('00000000-0000-0000-0000-0000000000e7', '00000000-0000-0000-0000-0000000000b7', 'Usta 7');
INSERT INTO services (id, business_id, name, price, duration_minutes, sort_order) VALUES
 ('00000000-0000-0000-0000-00000000d301', '00000000-0000-0000-0000-0000000000b3', 'Saç Kesimi', 550, 30, 0),
 ('00000000-0000-0000-0000-00000000d302', '00000000-0000-0000-0000-0000000000b3', 'Sakal Kesimi', 350, 30, 1),
 ('00000000-0000-0000-0000-00000000d303', '00000000-0000-0000-0000-0000000000b3', 'Saç ve Sakal Tıraşı', 700, 30, 2),
 ('00000000-0000-0000-0000-00000000d304', '00000000-0000-0000-0000-0000000000b3', 'Fön', 100, 30, 3),
 ('00000000-0000-0000-0000-00000000d401', '00000000-0000-0000-0000-0000000000b4', 'Saç Kesimi', 450, 30, 0),
 ('00000000-0000-0000-0000-00000000d501', '00000000-0000-0000-0000-0000000000b5', 'Saç Kesimi', 100, 30, 0),
 ('00000000-0000-0000-0000-00000000d701', '00000000-0000-0000-0000-0000000000b7', 'Saç Kesimi', 200, 30, 0);
INSERT INTO employee_services (employee_id, service_id)
SELECT v.e::uuid, v.s::uuid FROM (VALUES
 ('00000000-0000-0000-0000-00000000e303', '00000000-0000-0000-0000-00000000d301'), ('00000000-0000-0000-0000-00000000e303', '00000000-0000-0000-0000-00000000d302'),
 ('00000000-0000-0000-0000-00000000e303', '00000000-0000-0000-0000-00000000d303'), ('00000000-0000-0000-0000-00000000e303', '00000000-0000-0000-0000-00000000d304'),
 ('00000000-0000-0000-0000-0000000000e4', '00000000-0000-0000-0000-00000000d401'), ('00000000-0000-0000-0000-0000000000e5', '00000000-0000-0000-0000-00000000d501'),
 ('00000000-0000-0000-0000-0000000000e7', '00000000-0000-0000-0000-00000000d701')) v(e, s);
SELECT ((now() AT TIME ZONE 'Europe/Istanbul')::date + 3) AS d3 \gset

SET ROLE anon;
SELECT t.ok((SELECT string_agg(business->>'slug', ',' ORDER BY business->>'slug') FROM search_businesses(p_query := 'Saç kesimi', p_city := 'Testili', p_limit := 50))
  = 'arama-berber,ucuz-kuafor', 'aramada örnek, deneme ve hizmeti olmayan işletmeler yok');
SELECT t.ok((SELECT max(total_count) FROM search_businesses(p_query := 'Saç kesimi', p_city := 'Testili', p_limit := 50)) = 2, 'toplam sayı yalnızca listelenebilir işletmeleri sayar');
SELECT t.ok((SELECT business->>'match_service' = 'Saç Kesimi' AND (business->>'match_price')::numeric = 550 AND (business->>'min_price')::numeric = 100
  AND business->>'match_service_id' = '00000000-0000-0000-0000-00000000d301'
  FROM search_businesses(p_query := 'Saç kesimi', p_city := 'Testili') WHERE business->>'slug' = 'arama-berber'), 'kartta aranan hizmet ve fiyatı (₺550), işletmenin en ucuz hizmeti (₺100) değil');
SELECT t.ok((SELECT string_agg(business->>'slug', ',') FROM search_businesses(p_query := 'Saç kesimi', p_city := 'Testili', p_max_price := 500)) = 'ucuz-kuafor',
  '₺500 ve altı: saç kesimi ₺550 olan işletme çıkmaz');
SELECT t.ok((SELECT count(*) FROM search_businesses(p_query := 'Saç kesimi', p_city := 'Testili', p_max_price := 550)) = 2, '₺550 sınırı ikisini de getirir');
SELECT t.ok((SELECT bool_and(business->>'match_service' = 'Saç Kesimi') AND count(*) = 3 FROM (
  SELECT business FROM search_businesses(p_query := 'SAÇ KESİMİ', p_city := 'Testili') WHERE business->>'slug' = 'arama-berber'
  UNION ALL SELECT business FROM search_businesses(p_query := 'sac kesimi', p_city := 'Testili') WHERE business->>'slug' = 'arama-berber'
  UNION ALL SELECT business FROM search_businesses(p_query := '  saç   KESİMİ ', p_city := 'Testili') WHERE business->>'slug' = 'arama-berber') x),
  'büyük/küçük harf, Türkçe karakter ve boşluk farkı yok sayılır');
SELECT t.ok((SELECT business->>'match_service' FROM search_businesses(p_query := 'sakal', p_city := 'Testili') WHERE business->>'slug' = 'arama-berber') = 'Sakal Kesimi',
  'birden fazla hizmet eşleşirse adı sorguyla başlayan seçilir');
SELECT t.ok((SELECT business->>'match_service' FROM search_businesses(p_query := 'saç', p_city := 'Testili') WHERE business->>'slug' = 'arama-berber') = 'Saç Kesimi',
  'eşit eşleşmede en ucuz hizmet seçilir');
SELECT t.ok((SELECT business->>'match_service' FROM search_businesses(p_query := 'saç', p_city := 'Testili', p_max_price := 300) WHERE business->>'slug' = 'arama-berber') IS NULL,
  'fiyat sınırına uyan eşleşen hizmet yoksa işletme listelenmez');
SELECT t.ok((SELECT business->>'match_service' FROM search_businesses(p_query := 'saç', p_city := 'Testili', p_max_price := 600) WHERE business->>'slug' = 'arama-berber') = 'Saç Kesimi',
  'gösterilen hizmet fiyat sınırının içindedir');
SELECT t.ok((SELECT (business->'match_service') = 'null'::jsonb FROM search_businesses(p_query := 'Arama', p_city := 'Testili', p_max_price := 400)) IS TRUE,
  'adıyla bulunan işletmede en düşük hizmet fiyatı kullanılır');
SELECT t.ok((SELECT string_agg(business->>'slug', ',' ORDER BY ord) FROM (SELECT business, row_number() OVER () ord FROM search_businesses(p_query := 'saç kesimi', p_city := 'Testili', p_sort := 'fiyat')) x)
  = 'ucuz-kuafor,arama-berber', 'En uygun fiyat sıralaması aranan hizmetin fiyatına göre');
SELECT t.ok(EXISTS (SELECT 1 FROM search_businesses(p_query := 'demo', p_city := 'Testili') WHERE business->>'slug' = 'rango-demo-kuafor'), 'demo işletme "demo" aramasıyla bulunur (App Store incelemesi)');
SELECT t.ok(NOT EXISTS (SELECT 1 FROM search_businesses(p_query := 'kuaför', p_city := 'Testili') WHERE business->>'slug' = 'rango-demo-kuafor')
  AND EXISTS (SELECT 1 FROM search_businesses(p_query := 'kuaför', p_city := 'Testili') WHERE business->>'slug' = 'ucuz-kuafor'), 'demo işletme sıradan aramalarda çıkmaz');
SELECT t.ok((SELECT business->'categories'->>'sector' FROM search_businesses(p_city := 'Testili') WHERE business->>'slug' = 'arama-berber') = 'guzellik', 'kategori nesnesinde sektör var');
SELECT t.ok(EXISTS (SELECT 1 FROM search_businesses(p_lat := NULL, p_lng := NULL, p_category := NULL, p_query := 'Saç kesimi', p_max_price := 500, p_min_rating := NULL,
  p_gender := NULL, p_available_today := false, p_featured := false, p_sort := 'mesafe', p_limit := 50, p_offset := 0) WHERE business->>'slug' = 'ucuz-kuafor' AND business ? 'match_price')
  AND NOT EXISTS (SELECT 1 FROM search_businesses(p_lat := NULL, p_lng := NULL, p_category := NULL, p_query := 'Saç kesimi', p_max_price := 500, p_min_rating := NULL,
  p_gender := NULL, p_available_today := false, p_featured := false, p_sort := 'mesafe', p_limit := 50, p_offset := 0) WHERE business->>'slug' = 'arama-berber'),
  'eski 12 parametreli çağrı yeni fiyat kuralını kullanır');
SELECT t.ok((SELECT count(*) FROM search_businesses(p_query := '%', p_city := 'Testili')) = 0 AND (SELECT count(*) FROM search_businesses(p_query := '_', p_city := 'Testili')) = 0,
  '% ve _ harf olarak aranır');

-- İlk boş saat
SELECT t.ok((SELECT count(*) = 1 AND bool_and(business_id = '00000000-0000-0000-0000-0000000000b3' AND slot_start = ((:'d3'::date + time '09:00') AT TIME ZONE 'Europe/Istanbul')
  AND cardinality(slots) = 3 AND duration_minutes = 30)
  FROM first_free_slots(ARRAY['00000000-0000-0000-0000-0000000000b3', '00000000-0000-0000-0000-0000000000b5', '00000000-0000-0000-0000-0000000000b6']::uuid[], :'d3', 1)),
  'ilk boş saat: örnek ve hizmeti olmayan işletme dönmez');
SELECT t.ok((SELECT service_id = '00000000-0000-0000-0000-00000000d302' AND service_name = 'Sakal Kesimi' AND price = 350
  FROM first_free_slots(ARRAY['00000000-0000-0000-0000-0000000000b3']::uuid[], :'d3', 1, NULL, NULL, ARRAY['00000000-0000-0000-0000-00000000d302', '00000000-0000-0000-0000-00000000d401']::uuid[])),
  'aranan hizmet verilirse ilk boş saat o hizmet için');
SELECT t.ok((SELECT slot_start = ((:'d3'::date + time '17:00') AT TIME ZONE 'Europe/Istanbul')
  FROM first_free_slots(ARRAY['00000000-0000-0000-0000-0000000000b3']::uuid[], :'d3', 1, '17:00', '20:00')), 'saat aralığı: 17:00–20:00 arasındaki ilk saat');
SELECT t.ok(NOT EXISTS (
  SELECT 1 FROM first_free_slots(ARRAY['00000000-0000-0000-0000-0000000000b3']::uuid[], :'d3', 1) f
  WHERE f.slot_start NOT IN (SELECT g.slot_start FROM get_available_slots(f.service_id, NULL, :'d3') g)), 'ilk boş saat get_available_slots ile aynı');
RESET ROLE;
INSERT INTO time_slots (business_id, starts_at, ends_at) VALUES
 ('00000000-0000-0000-0000-0000000000b3', (:'d3'::date + time '00:00') AT TIME ZONE 'Europe/Istanbul', (:'d3'::date + 1 + time '00:00') AT TIME ZONE 'Europe/Istanbul');
SET ROLE anon;
SELECT t.ok((SELECT slot_start IS NULL AND slots IS NULL FROM first_free_slots(ARRAY['00000000-0000-0000-0000-0000000000b3']::uuid[], :'d3', 1)), 'dolu günde slot_start boş döner');
SELECT t.ok((SELECT slot_start = ((:'d3'::date + 1 + time '09:00') AT TIME ZONE 'Europe/Istanbul') FROM first_free_slots(ARRAY['00000000-0000-0000-0000-0000000000b3']::uuid[], :'d3', 2)),
  'dolu günden sonraki ilk boş gün');
SELECT t.ok((SELECT string_agg(business->>'slug', ',') FROM search_businesses(p_city := 'Testili', p_free_from := :'d3')) = 'ucuz-kuafor', 'tarih filtresi: o gün dolu işletme çıkmaz');
SELECT t.ok((SELECT count(*) = 2 AND max(total_count) = 2 FROM search_businesses(p_city := 'Testili', p_free_from := :'d3', p_free_to := :'d3'::date + 1)), 'iki günlük aralıkta ikisi de var');
SELECT t.ok((SELECT count(*) FROM search_businesses(p_city := 'Testili', p_free_from := :'d3', p_free_to := :'d3'::date + 1, p_free_time_from := '18:00', p_free_time_to := '20:00')) = 0,
  'kapanıştan sonraki saat aralığında işletme yok');
SELECT t.ok((SELECT count(*) FROM first_free_slots(ARRAY['00000000-0000-0000-0000-0000000000b3']::uuid[], :'d3', 30)) = 1, '30 gün istenince 7 güne kısılır, hata vermez');
RESET ROLE;
INSERT INTO time_slots (business_id, starts_at, ends_at)
SELECT b, ((now() AT TIME ZONE 'Europe/Istanbul')::date + time '00:00') AT TIME ZONE 'Europe/Istanbul', ((now() AT TIME ZONE 'Europe/Istanbul')::date + 1 + time '00:00') AT TIME ZONE 'Europe/Istanbul'
FROM unnest(ARRAY['00000000-0000-0000-0000-0000000000b3', '00000000-0000-0000-0000-0000000000b4']::uuid[]) b;
SET ROLE anon;
SELECT t.ok((SELECT count(*) FROM search_businesses(p_city := 'Testili', p_available_today := true)) = 0, 'Bugün müsait: bugünü dolu işletme çıkmaz (çalışma saati açık olsa da)');
SELECT t.err($$SELECT * FROM private.business_first_slot('00000000-0000-0000-0000-0000000000b3', current_date, current_date)$$, 'permission denied', 'yardımcı fonksiyon ziyaretçiye kapalı');
RESET ROLE;
SELECT t.ok((SELECT count(*) FROM pg_proc WHERE proname = 'first_free_slots') = 2, 'first_free_slots: public ve private');

-- Uzmanlara göre: kısa hizmetleri yapan uzman izinliyken işletme "dolu" sayılmaz; aranan hizmetin uzmanı
-- yoksa başka bir hizmetin saati onun yerine gösterilmez.
INSERT INTO auth.users (id, email, raw_user_meta_data, raw_app_meta_data, email_confirmed_at) VALUES
 ('00000000-0000-0000-0000-0000000000a8', 'owner8@example.com', '{"account_type":"business","full_name":"Uzman Salon Sahibi"}', '{"provider":"email"}', now());
INSERT INTO businesses (id, owner_id, category_id, name, slug, status, city)
SELECT '00000000-0000-0000-0000-0000000000b8', '00000000-0000-0000-0000-0000000000a8', c.id, 'Uzman Salon', 'uzman-salon', 'approved', 'Testili2'
FROM categories c WHERE c.slug = 'berber';
INSERT INTO working_hours (business_id, weekday, open_time, close_time)
SELECT '00000000-0000-0000-0000-0000000000b8', d, '09:00', '18:00' FROM generate_series(1,7) d;
INSERT INTO employees (id, business_id, full_name) VALUES
 ('00000000-0000-0000-0000-0000000000e8', '00000000-0000-0000-0000-0000000000b8', 'Kaş Uzmanı'),
 ('00000000-0000-0000-0000-0000000000e9', '00000000-0000-0000-0000-0000000000b8', 'Saç Uzmanı');
INSERT INTO services (id, business_id, name, price, duration_minutes, sort_order) VALUES
 ('00000000-0000-0000-0000-00000000d801', '00000000-0000-0000-0000-0000000000b8', 'Kaş Alımı', 150, 15, 0),
 ('00000000-0000-0000-0000-00000000d802', '00000000-0000-0000-0000-0000000000b8', 'Bıyık Alımı', 100, 10, 1),
 ('00000000-0000-0000-0000-00000000d803', '00000000-0000-0000-0000-0000000000b8', 'Saç Kesimi', 500, 30, 2),
 ('00000000-0000-0000-0000-00000000d804', '00000000-0000-0000-0000-0000000000b8', 'Erkek Saç Kesimi', 550, 30, 3),
 ('00000000-0000-0000-0000-00000000d805', '00000000-0000-0000-0000-0000000000b8', 'Sakal', 200, 30, 4),
 ('00000000-0000-0000-0000-00000000d806', '00000000-0000-0000-0000-0000000000b8', 'Sakal Uzun', 300, 30, 5);
INSERT INTO employee_services (employee_id, service_id)
SELECT v.e::uuid, v.s::uuid FROM (VALUES
 ('00000000-0000-0000-0000-0000000000e8', '00000000-0000-0000-0000-00000000d801'), ('00000000-0000-0000-0000-0000000000e8', '00000000-0000-0000-0000-00000000d802'),
 ('00000000-0000-0000-0000-0000000000e9', '00000000-0000-0000-0000-00000000d803'), ('00000000-0000-0000-0000-0000000000e9', '00000000-0000-0000-0000-00000000d806')) v(e, s);
-- Kaş uzmanı o gün izinli (uzmana özel kapalı zaman).
INSERT INTO time_slots (business_id, employee_id, starts_at, ends_at) VALUES
 ('00000000-0000-0000-0000-0000000000b8', '00000000-0000-0000-0000-0000000000e8',
  (:'d3'::date + time '00:00') AT TIME ZONE 'Europe/Istanbul', (:'d3'::date + 1 + time '00:00') AT TIME ZONE 'Europe/Istanbul');
SET ROLE anon;
SELECT t.ok((SELECT slot_start = ((:'d3'::date + time '09:00') AT TIME ZONE 'Europe/Istanbul') AND service_name = 'Saç Kesimi'
  FROM first_free_slots(ARRAY['00000000-0000-0000-0000-0000000000b8']::uuid[], :'d3', 1)),
  'kısa hizmetlerin uzmanı izinliyken diğer uzmanın ilk boş saati gelir');
SELECT t.ok((SELECT count(*) FROM search_businesses(p_city := 'Testili2', p_free_from := :'d3')) = 1, 'tarih filtresi: bir uzmanı boş olan işletme listelenir');
SELECT t.ok((SELECT slot_start IS NULL AND slots IS NULL AND service_name = 'Erkek Saç Kesimi'
  FROM first_free_slots(ARRAY['00000000-0000-0000-0000-0000000000b8']::uuid[], :'d3', 7, NULL, NULL, ARRAY['00000000-0000-0000-0000-00000000d804']::uuid[])),
  'uzmanı olmayan aranan hizmet: başka hizmetin saati gösterilmez, boş saat yok döner');
SELECT t.ok((SELECT count(*) FROM search_businesses(p_city := 'Testili2', p_query := 'erkek saç kesimi', p_free_from := :'d3', p_free_to := :'d3'::date + 1)) = 0,
  'tarih filtresi: aranan hizmet randevuya kapalıysa işletme çıkmaz');
SELECT t.ok((SELECT business->>'match_service' = 'Erkek Saç Kesimi' FROM search_businesses(p_city := 'Testili2', p_query := 'erkek saç kesimi')),
  'tarih filtresi olmadan aranan hizmet yine eşleşir (fiyatı görünür)');
-- "Sakal" (₺200) adı tam eşleşir ama uzmanı yok; "Sakal Uzun" (₺300) randevuya açık: o seçilir, işletme listelenir.
SELECT t.ok((SELECT business->>'match_service' = 'Sakal Uzun' AND (business->>'match_price')::numeric = 300
  FROM search_businesses(p_city := 'Testili2', p_query := 'sakal')), 'randevuya açık eşleşen hizmet, uzmanı olmayan tam eşleşmeden önce gelir');
SELECT t.ok((SELECT count(*) FROM search_businesses(p_city := 'Testili2', p_query := 'sakal', p_free_from := :'d3')) = 1,
  'tarih filtresi: başka bir eşleşen hizmeti randevuya açık işletme listelenir');
RESET ROLE;
-- today_open: "Bugün dolu" yalnızca bugün hâlâ bir randevu başlatılabilecekken söylenir.
SELECT (now() AT TIME ZONE 'Europe/Istanbul')::time < time '20:00' AS early,
       (now() AT TIME ZONE 'Europe/Istanbul')::time < time '23:00' AS before23 \gset
UPDATE working_hours SET open_time = '00:00', close_time = ((now() AT TIME ZONE 'Europe/Istanbul') + interval '3 hours')::time, is_closed = false
WHERE business_id = '00000000-0000-0000-0000-0000000000b8' AND weekday = extract(isodow FROM (now() AT TIME ZONE 'Europe/Istanbul')::date)::int AND :'early';
SET ROLE anon;
SELECT t.ok(NOT :'early' OR (SELECT today_open FROM first_free_slots(ARRAY['00000000-0000-0000-0000-0000000000b8']::uuid[])),
  'today_open: kapanışa 3 saat varken bugün randevu başlatılabilir');
RESET ROLE;
-- Kalan sürenin tamamı molada: bugün başlatılabilecek saat yok (dolu değil).
UPDATE working_hours SET break_start = ((now() AT TIME ZONE 'Europe/Istanbul') + interval '30 minutes')::time,
  break_end = ((now() AT TIME ZONE 'Europe/Istanbul') + interval '3 hours')::time
WHERE business_id = '00000000-0000-0000-0000-0000000000b8' AND weekday = extract(isodow FROM (now() AT TIME ZONE 'Europe/Istanbul')::date)::int AND :'early';
SET ROLE anon;
SELECT t.ok(NOT :'early' OR (SELECT NOT today_open FROM first_free_slots(ARRAY['00000000-0000-0000-0000-0000000000b8']::uuid[])),
  'today_open: kalan başlangıçların hepsi moladaysa false');
RESET ROLE;
UPDATE working_hours SET break_start = NULL, break_end = NULL
WHERE business_id = '00000000-0000-0000-0000-0000000000b8' AND weekday = extract(isodow FROM (now() AT TIME ZONE 'Europe/Istanbul')::date)::int;
UPDATE working_hours SET open_time = '00:00', close_time = ((now() AT TIME ZONE 'Europe/Istanbul') + interval '30 minutes')::time, is_closed = false
WHERE business_id = '00000000-0000-0000-0000-0000000000b8' AND weekday = extract(isodow FROM (now() AT TIME ZONE 'Europe/Istanbul')::date)::int AND :'before23';
SET ROLE anon;
SELECT t.ok(NOT :'before23' OR (SELECT NOT today_open AND (slot_start IS NULL OR slot_start::date >= (now() AT TIME ZONE 'Europe/Istanbul')::date)
  FROM first_free_slots(ARRAY['00000000-0000-0000-0000-0000000000b8']::uuid[])),
  'today_open: kapanışa en erken rezervasyon süresinden az kaldıysa bugün sayılmaz (dolu değil, geç)');
RESET ROLE;
UPDATE working_hours SET is_closed = true
WHERE business_id = '00000000-0000-0000-0000-0000000000b8' AND weekday = extract(isodow FROM (now() AT TIME ZONE 'Europe/Istanbul')::date)::int;
SET ROLE anon;
SELECT t.ok((SELECT NOT today_open FROM first_free_slots(ARRAY['00000000-0000-0000-0000-0000000000b8']::uuid[])), 'today_open: kapalı günde false');
RESET ROLE;

-- ---------------------------------------------------------------- paket hizmetler
SELECT t.login('00000000-0000-0000-0000-0000000000a3'); SET ROLE authenticated;
UPDATE services SET package_items = ARRAY['00000000-0000-0000-0000-00000000d301', '00000000-0000-0000-0000-00000000d302']::uuid[] WHERE id = '00000000-0000-0000-0000-00000000d303';
SELECT t.ok((SELECT cardinality(package_items) FROM services WHERE id = '00000000-0000-0000-0000-00000000d303') = 2, 'sahip paket içeriğini seçer');
SELECT t.err($$UPDATE services SET package_items = ARRAY['00000000-0000-0000-0000-00000000d301']::uuid[] WHERE id = '00000000-0000-0000-0000-00000000d304'$$, 'services_package_items_check', 'tek hizmetlik paket olmaz');
SELECT t.err($$UPDATE services SET package_items = ARRAY['00000000-0000-0000-0000-00000000d304', '00000000-0000-0000-0000-00000000d301']::uuid[] WHERE id = '00000000-0000-0000-0000-00000000d304'$$, 'services_package_items_check', 'paket kendini içeremez');
SELECT t.err($$UPDATE services SET package_items = ARRAY['00000000-0000-0000-0000-00000000d302', '00000000-0000-0000-0000-00000000d302']::uuid[] WHERE id = '00000000-0000-0000-0000-00000000d304'$$, 'VEYRA_INVALID_INPUT_PACKAGE', 'aynı hizmet iki kez yazılamaz');
SELECT t.err($$UPDATE services SET package_items = ARRAY['00000000-0000-0000-0000-00000000d302', '00000000-0000-0000-0000-00000000d401']::uuid[] WHERE id = '00000000-0000-0000-0000-00000000d304'$$, 'VEYRA_INVALID_INPUT_PACKAGE', 'başka işletmenin hizmeti pakete giremez');
SELECT t.err($$UPDATE services SET package_items = ARRAY['00000000-0000-0000-0000-00000000d303', '00000000-0000-0000-0000-00000000d302']::uuid[] WHERE id = '00000000-0000-0000-0000-00000000d304'$$, 'VEYRA_INVALID_INPUT_PACKAGE', 'paket başka paketi içeremez');
SELECT t.err($$UPDATE services SET package_items = ARRAY['00000000-0000-0000-0000-00000000d302', '00000000-0000-0000-0000-00000000d304']::uuid[] WHERE id = '00000000-0000-0000-0000-00000000d301'$$, 'VEYRA_INVALID_INPUT_PACKAGE', 'paketin içindeki hizmet paket yapılamaz');
INSERT INTO services (business_id, name, price, duration_minutes) VALUES ('00000000-0000-0000-0000-0000000000b3', 'Eski sürüm hizmeti', 100, 30);
SELECT t.ok((SELECT package_items = '{}' FROM services WHERE name = 'Eski sürüm hizmeti'), 'package_items gönderilmeden eklenen hizmet normal hizmettir');
RESET ROLE; SELECT t.login('00000000-0000-0000-0000-0000000000a4'); SET ROLE authenticated;
UPDATE services SET package_items = '{}' WHERE id = '00000000-0000-0000-0000-00000000d303';
RESET ROLE; SELECT t.login(NULL);
SELECT t.ok((SELECT cardinality(package_items) FROM services WHERE id = '00000000-0000-0000-0000-00000000d303') = 2, 'başka işletme paketi değiştiremez');
DELETE FROM services WHERE id = '00000000-0000-0000-0000-00000000d302';
UPDATE services SET price = 650 WHERE id = '00000000-0000-0000-0000-00000000d303';
SELECT t.ok((SELECT price = 650 AND cardinality(package_items) = 2 FROM services WHERE id = '00000000-0000-0000-0000-00000000d303'), 'içindeki hizmet silinen paket yine kaydedilebilir');


\echo '=== Telefon bildirimleri (push) ve müşterilere duyuru'
-- pg_net taslağı: istekleri tabloya yazar.
CREATE SCHEMA net;
CREATE TABLE net.calls (url text, headers jsonb);
CREATE FUNCTION net.http_post(url text, body jsonb DEFAULT '{}', params jsonb DEFAULT '{}', headers jsonb DEFAULT '{}', timeout_milliseconds integer DEFAULT 5000)
RETURNS bigint LANGUAGE sql AS $$ INSERT INTO net.calls VALUES ($1, $4) RETURNING 1::bigint $$;
CREATE TABLE t.tok AS SELECT repeat('a1', 32) AS ios, 'cihaz-fcm-token_123456:ABC' AS android, (SELECT secret FROM private.push_config) AS secret;
GRANT SELECT ON t.tok TO anon, authenticated, service_role;

SELECT t.login('00000000-0000-0000-0000-0000000000a1'); SET ROLE authenticated;
SELECT public.register_push_device((SELECT ios FROM t.tok), 'ios');
SELECT public.register_push_device((SELECT ios FROM t.tok), 'ios');
SELECT t.ok((SELECT count(*) = 1 FROM (SELECT id, platform FROM push_devices) d), 'sahip telefonunu kaydeder, ikinci kayıt çoğaltmaz');
SELECT t.err($$SELECT token FROM push_devices$$, 'permission denied', 'cihaz anahtarı okunamaz');
SELECT t.err($$SELECT public.register_push_device('../../x', 'ios')$$, 'VEYRA_INVALID_INPUT', 'geçersiz cihaz anahtarı reddedilir');
SELECT t.err($$SELECT public.push_claim('x', ARRAY['ios'], 10)$$, 'permission denied', 'kullanıcı gönderim kuyruğunu okuyamaz');
SELECT t.err($$SELECT public.admin_notify_customers(NULL, 'Merhaba', '', '/kesfet')$$, 'VEYRA_FORBIDDEN', 'yönetici olmayan müşterilere duyuru gönderemez');
RESET ROLE; SELECT t.login('00000000-0000-0000-0000-0000000000c1'); SET ROLE authenticated;
SELECT public.register_push_device((SELECT android FROM t.tok), 'android');
SELECT t.ok((SELECT count(*) = 1 FROM (SELECT id FROM push_devices) d), 'müşteri yalnızca kendi telefonunu görür');
RESET ROLE; SELECT t.login(NULL); SET ROLE anon;
SELECT t.err($$SELECT public.register_push_device('cihaz-fcm-token_123456:XYZ', 'android')$$, 'permission denied', 'girişsiz telefon kaydedilemez');
RESET ROLE;

SELECT t.login('00000000-0000-0000-0000-0000000000ad'); SET ROLE authenticated;
SELECT t.ok(public.admin_notify_businesses('all', '{}', 'Sahiplere duyuru', 'Metin', '/isletme') >= 2, 'işletmelere duyuru gider');
SELECT t.ok(public.admin_notify_customers(NULL, 'Müşterilere duyuru', 'Metin', '/kesfet')
  = (SELECT count(*) FROM profiles WHERE role = 'customer' AND deleted_at IS NULL AND NOT is_suspended), 'duyuru tüm müşterilere gider');
SELECT t.ok(public.admin_notify_customers(ARRAY['00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000a1']::uuid[], 'Seçili duyuru', '', NULL) = 1, 'seçili duyuruda müşteri olmayan hesap atlanır');
SELECT t.err($$SELECT public.admin_notify_customers('{}', 'Boş seçim', '', '/kesfet')$$, 'VEYRA_INVALID_INPUT', 'boş seçim herkese gitmez');
SELECT t.err($$SELECT public.admin_notify_customers(NULL, 'Dış bağlantı', '', '//evil.tld')$$, 'VEYRA_INVALID_INPUT', 'müşteri duyurusunda dış bağlantı olmaz');
SELECT t.ok((SELECT array_agg(audience ORDER BY audience) FROM admin_broadcasts) @> ARRAY['customers', 'customers_selected'], 'müşteri duyuruları geçmişe yazılır');
RESET ROLE; SELECT t.login(NULL);
SELECT t.ok((SELECT count(*) = 2 FROM private.push_queue), 'yalnızca telefonu kayıtlı kullanıcılar için kuyruğa girer');
SELECT t.ok((SELECT count(*) = 2 AND bool_and(headers ->> 'X-Push-Secret' = (SELECT secret FROM t.tok)) FROM net.calls), 'duyuru başına tek çağrı yapılır');

SET ROLE service_role;
SELECT t.err($$SELECT * FROM public.push_claim('yanlis', ARRAY['ios', 'android'], 10)$$, 'VEYRA_FORBIDDEN', 'yanlış gizli anahtarla kuyruk okunamaz');
SELECT t.ok((SELECT count(*) = 0 FROM public.push_claim((SELECT secret FROM t.tok), '{}', 10)), 'servis ayarlı değilse satır alınmaz');
SELECT t.ok((SELECT count(*) = 1 AND min(title) = 'Sahiplere duyuru' AND min(link) = '/isletme' FROM public.push_claim((SELECT secret FROM t.tok), ARRAY['ios'], 10)), 'iOS satırı alınır');
SELECT t.ok((SELECT count(*) = 0 FROM public.push_claim((SELECT secret FROM t.tok), ARRAY['ios'], 10)), 'alınan satır ikinci kez verilmez');
RESET ROLE;
UPDATE private.push_queue SET claimed_at = now() - interval '3 minutes' WHERE claimed_at IS NOT NULL;
SET ROLE service_role;
CREATE TEMP TABLE claimed AS SELECT * FROM public.push_claim((SELECT secret FROM t.tok), ARRAY['ios', 'android'], 10);
SELECT t.ok((SELECT count(*) = 2 FROM claimed), 'yarım kalan gönderim yeniden denenir');
SELECT public.push_finish((SELECT secret FROM t.tok), (SELECT array_agg(queue_id) FROM claimed), '{}');
RESET ROLE;
SELECT t.ok((SELECT count(*) = 0 FROM private.push_queue), 'gönderilen satır kuyruktan silinir');

-- Aynı telefonda başka hesap: eski hesabın bekleyen bildirimi yeni hesaba gitmez.
SELECT public.notify('00000000-0000-0000-0000-0000000000c1', 'support', 'Eski hesaba', '', '/destek');
SELECT t.login('00000000-0000-0000-0000-0000000000c2'); SET ROLE authenticated;
SELECT public.register_push_device((SELECT android FROM t.tok), 'android');
RESET ROLE;
SELECT t.ok((SELECT count(*) = 0 FROM private.push_queue) AND (SELECT user_id = '00000000-0000-0000-0000-0000000000c2' FROM push_devices WHERE platform = 'android'),
  'telefon yeni hesaba geçer, eski hesabın bildirimi düşer');

-- Süresi geçen satır silinir, bekleyen satır yeniden denenir.
SELECT public.notify('00000000-0000-0000-0000-0000000000c2', 'support', 'Eski', '', '/destek');
UPDATE private.push_queue SET created_at = now() - interval '2 hours';
SELECT public.notify('00000000-0000-0000-0000-0000000000c2', 'support', 'Yeni', '', '/destek');
UPDATE private.push_queue SET created_at = now() - interval '1 minute' WHERE created_at > now() - interval '1 hour';
TRUNCATE net.calls;
SELECT private.push_retry();
SELECT t.ok((SELECT count(*) = 1 FROM private.push_queue) AND (SELECT count(*) = 1 FROM net.calls), 'bir saatlik satır düşer, bekleyen yeniden denenir');

-- Çağrı hata verse de bildirim yazılır.
ALTER FUNCTION net.http_post(text, jsonb, jsonb, jsonb, integer) RENAME TO http_post_kapali;
SELECT public.notify('00000000-0000-0000-0000-0000000000c2', 'support', 'Yine de yazılır', '', '/destek');
SELECT t.ok(EXISTS (SELECT 1 FROM notifications WHERE title = 'Yine de yazılır'), 'push hatası bildirimi engellemez');
ALTER FUNCTION net.http_post_kapali(text, jsonb, jsonb, jsonb, integer) RENAME TO http_post;

SELECT t.login(NULL); SET ROLE anon;
SELECT public.unregister_push_device((SELECT ios FROM t.tok));
RESET ROLE;
SELECT t.ok((SELECT count(*) = 0 FROM push_devices WHERE platform = 'ios'), 'çıkıştan sonra telefon kaydı silinir');
UPDATE profiles SET deleted_at = now() WHERE id = '00000000-0000-0000-0000-0000000000c2';
SELECT t.ok((SELECT count(*) = 0 FROM push_devices), 'hesap silinince telefon kaydı silinir');

\echo 'TÜM TESTLER GEÇTİ'
