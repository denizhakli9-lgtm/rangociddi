-- 9. The existing customer flow still works after the business-panel migrations:
--    create_appointment (zero deposit; deposit paid with pay_deposit in test mode), business_update_appointment
--    approve/complete (commission for Rango rows, none for business rows), customer cancel, release_expired_holds,
--    send_appointment_message (Rango booking works, business booking refused).
SET client_min_messages = warning;
BEGIN;
SELECT dbt.settings('test');

SELECT dbt.set('ece', dbt.new_user('ece@ef.test', 'Ece Yılmaz', '+905321112233'));
SELECT dbt.set('can', dbt.new_user('can@ef.test', 'Can Demir', '+905339998877'));
SELECT dbt.set('ownz', dbt.new_user('ownz@ef.test', 'Zeynep Sahip', '+905320000001', 'business'));
SELECT dbt.set('ownd', dbt.new_user('ownd@ef.test', 'Deniz Sahip', '+905320000002', 'business'));
SELECT dbt.eq((SELECT role FROM profiles WHERE id = dbt.id('ownz')), 'business', 'sign-up trigger gives the business role');
SELECT dbt.set('bz', dbt.new_business(dbt.id('ownz'), 'Sıfır Kapora Salon'));
SELECT dbt.set('bd', dbt.new_business(dbt.id('ownd'), 'Kaporalı Salon', 'percentage', 20));
SELECT dbt.set('sz', dbt.new_service(dbt.id('bz'), 'Saç Kesimi', 600, 60));
SELECT dbt.set('sd', dbt.new_service(dbt.id('bd'), 'Fön', 500, 30));
SELECT dbt.set('ez', dbt.new_employee(dbt.id('bz'), 'Mert Yıldız', ARRAY[dbt.id('sz')]));
SELECT dbt.set('ed', dbt.new_employee(dbt.id('bd'), 'Ayşe Koç', ARRAY[dbt.id('sd')]));

-- 1. Zero-deposit booking ------------------------------------------------------------------------------------
SELECT dbt.login(dbt.id('ece'));
SELECT dbt.ok(EXISTS (SELECT 1 FROM public.get_available_slots(dbt.id('sz'), dbt.id('ez'), dbt.day(2))
                      WHERE slot_start = dbt.at(dbt.day(2), '10:00')), 'slot 10:00 is offered');
SELECT dbt.set('az', public.create_appointment(dbt.id('sz'), dbt.id('ez'), dbt.at(dbt.day(2), '10:00'), 'Kısa kesim'));
SELECT dbt.eq((SELECT count(*) FROM appointments WHERE id = dbt.id('az')), 1::bigint, 'customer sees her booking');
SELECT dbt.ok(NOT EXISTS (SELECT 1 FROM public.get_available_slots(dbt.id('sz'), dbt.id('ez'), dbt.day(2))
                          WHERE slot_start = dbt.at(dbt.day(2), '10:00')), 'booked slot no longer offered');
SELECT dbt.logout();
SELECT dbt.eq((SELECT status FROM appointments WHERE id = dbt.id('az')), 'confirmed', 'zero deposit: auto-confirmed');
SELECT dbt.eq((SELECT source FROM appointments WHERE id = dbt.id('az')), 'rango', 'source rango by default');
SELECT dbt.eq((SELECT count(*) FROM payments WHERE appointment_id = dbt.id('az') AND amount = 0 AND status = 'paid'), 1::bigint,
  'zero deposit: a paid 0 TL payments row as before');
SELECT dbt.eq((SELECT c.profile_id FROM appointments a JOIN business_customers c ON c.id = a.business_customer_id
               WHERE a.id = dbt.id('az')), dbt.id('ece'), 'booking linked to the customer card');

-- 2. Deposit booking paid in test mode ------------------------------------------------------------------------
SELECT dbt.login(dbt.id('ece'));
SELECT dbt.set('ad', public.create_appointment(dbt.id('sd'), dbt.id('ed'), dbt.at(dbt.day(2), '11:00'), ''));
SELECT dbt.eq((SELECT status FROM appointments WHERE id = dbt.id('ad')), 'pending_payment', 'deposit: payment hold');
SELECT public.record_sale_consent(dbt.id('ad'), '2026-11-20', 'tr');
SELECT dbt.eq(public.pay_deposit(dbt.id('ad'), '4242', 'Test'), 'confirmed', 'pay_deposit confirms');
SELECT dbt.logout();
SELECT dbt.ok((SELECT provider_payment_id LIKE 'TEST-%' AND status = 'paid' AND amount = 100 FROM payments WHERE appointment_id = dbt.id('ad')),
  'test deposit 100 TL paid');
SELECT dbt.eq((SELECT booking_count FROM businesses WHERE id = dbt.id('bd')), 1, 'booking_count incremented');

-- 3. Owner approve + complete: commission for the Rango booking -----------------------------------------------
SELECT dbt.login(dbt.id('ownz'));
SELECT public.business_update_appointment(dbt.id('az'), 'approve');
SELECT dbt.ok((SELECT approved_at IS NOT NULL FROM appointments WHERE id = dbt.id('az')), 'approve records the decision');
SELECT dbt.expect_error(format('SELECT public.business_update_appointment(%L, %L)', dbt.id('az'), 'complete'), 'VEYRA_TOO_EARLY');
SELECT dbt.logout();
SELECT dbt.move(dbt.id('az'), dbt.at(dbt.day(-1), '10:00'));
SELECT dbt.login(dbt.id('ownz'));
SELECT public.business_update_appointment(dbt.id('az'), 'complete');
SELECT dbt.logout();
SELECT dbt.eq((SELECT commission_amount FROM commission_records WHERE appointment_id = dbt.id('az')), 60.00, 'commission 10% of 600');
SELECT dbt.ok(EXISTS (SELECT 1 FROM notifications WHERE user_id = dbt.id('ece') AND type = 'review_request'), 'review request sent');

-- 4. Business-source appointment: completed without commission ------------------------------------------------
SELECT dbt.login(dbt.id('ownz'));
SELECT dbt.set('m1', public.business_create_appointment(dbt.id('bz'), dbt.id('sz'), dbt.id('ez'), dbt.at(dbt.day(2), '15:00'),
  gen_random_uuid(), NULL, 'Telefon Müşterisi', '0533 777 66 55', 'WhatsApp'));
SELECT dbt.logout();
SELECT dbt.ok((SELECT source = 'business' AND customer_id IS NULL AND status = 'confirmed' AND approved_at IS NOT NULL
                      AND deposit_amount = 0 AND remaining_amount = 600 FROM appointments WHERE id = dbt.id('m1')),
  'business appointment stored as confirmed, approved, no deposit');
SELECT dbt.eq((SELECT count(*) FROM payments WHERE appointment_id = dbt.id('m1')), 0::bigint, 'no payments row for business appointments');
SELECT dbt.eq((SELECT booking_count FROM businesses WHERE id = dbt.id('bz')), 1, 'booking_count untouched by business appointments');
SELECT dbt.move(dbt.id('m1'), dbt.at(dbt.day(-1), '15:00'));
SELECT dbt.login(dbt.id('ownz'));
SELECT public.business_update_appointment(dbt.id('m1'), 'complete');
SELECT dbt.logout();
SELECT dbt.eq((SELECT status FROM appointments WHERE id = dbt.id('m1')), 'completed', 'business appointment completed');
SELECT dbt.eq((SELECT count(*) FROM commission_records WHERE appointment_id = dbt.id('m1')), 0::bigint, 'no commission for business source');
-- The source never changes.
SELECT dbt.expect_error(format('UPDATE appointments SET source = %L WHERE id = %L', 'rango', dbt.id('m1')), 'VEYRA_INVALID_STATE');

-- 5. Customer cancel ---------------------------------------------------------------------------------------------
SELECT dbt.login(dbt.id('can'));
SELECT dbt.set('ac', public.create_appointment(dbt.id('sd'), dbt.id('ed'), dbt.at(dbt.day(4), '12:00'), ''));
SELECT public.pay_deposit(dbt.id('ac'), '4242', 'Test');
SELECT dbt.eq(public.cancel_appointment(dbt.id('ac'), 'Gelemiyorum'), 'refund', 'in-window customer cancel refunds the deposit');
SELECT dbt.logout();
SELECT dbt.ok((SELECT status = 'cancelled' AND cancelled_by = 'customer' FROM appointments WHERE id = dbt.id('ac')), 'cancelled by customer');
SELECT dbt.eq((SELECT status FROM payments WHERE appointment_id = dbt.id('ac')), 'refund_pending', 'deposit refund opened');

-- 6. Expired holds are released ------------------------------------------------------------------------------
SELECT dbt.login(dbt.id('can'));
SELECT dbt.set('ah', public.create_appointment(dbt.id('sd'), dbt.id('ed'), dbt.at(dbt.day(3), '09:00'), ''));
SELECT dbt.logout();
UPDATE appointments SET created_at = now() - interval '20 minutes' WHERE id = dbt.id('ah');
SELECT public.release_expired_holds(NULL);
SELECT dbt.ok((SELECT status = 'cancelled' AND cancelled_by = 'system' FROM appointments WHERE id = dbt.id('ah')), 'expired hold released');
SELECT dbt.eq((SELECT status FROM payments WHERE appointment_id = dbt.id('ah')), 'cancelled', 'hold payment cancelled');

-- 7. Chat: Rango booking works, business booking refused ------------------------------------------------------
SELECT dbt.login(dbt.id('ownd'));
SELECT dbt.ok(public.send_appointment_message(dbt.id('ad'), 'Merhaba, randevunuz onaylandı.') IS NOT NULL, 'owner writes on a Rango booking');
SELECT dbt.login(dbt.id('ece'));
SELECT dbt.ok(public.send_appointment_message(dbt.id('ad'), 'Teşekkürler!') IS NOT NULL, 'customer answers');
SELECT dbt.login(dbt.id('ownz'));
SELECT dbt.set('m2', public.business_create_appointment(dbt.id('bz'), dbt.id('sz'), dbt.id('ez'), dbt.at(dbt.day(3), '15:00'),
  gen_random_uuid(), NULL, 'Yürüyen Müşteri'));
SELECT dbt.expect_error(format('SELECT public.send_appointment_message(%L, %L)', dbt.id('m2'), 'Merhaba'), 'VEYRA_NOT_FOUND',
  'chat on a business appointment is refused');
-- Owner cancels the business appointment: no refund, nobody notified.
SELECT dbt.eq(public.cancel_appointment(dbt.id('m2'), ''), 'no_refund', 'owner cancels a business appointment');
SELECT dbt.logout();
SELECT dbt.ok((SELECT status = 'cancelled' AND cancelled_by = 'business' FROM appointments WHERE id = dbt.id('m2')), 'business appointment cancelled');

-- 8. Admin overview and agent counts leave business-source rows out -----------------------------------------
SELECT dbt.set('adm', dbt.new_user('adm@ef.test', 'Rango Yönetici', NULL));
SELECT dbt.make_admin(dbt.id('adm'));
SELECT dbt.login(dbt.id('adm'));
SELECT dbt.set('stats', public.admin_stats()::text);
SELECT dbt.logout();
SELECT dbt.eq((SELECT ((dbt.v('stats'))::jsonb ->> 'appointments_completed')::int),
  (SELECT count(*)::int FROM appointments WHERE status = 'completed' AND source <> 'business'), 'admin_stats counts Rango rows only');
SELECT dbt.ok((SELECT count(*) FROM appointments WHERE status = 'completed' AND source = 'business') > 0, 'a completed business row exists');
SELECT dbt.login(dbt.id('ownz'));
SELECT dbt.set('m3', public.business_create_appointment(dbt.id('bz'), dbt.id('sz'), dbt.id('ez'), dbt.at(dbt.day(5), '15:00'),
  gen_random_uuid(), NULL, 'Gelecek Müşteri'));
SELECT dbt.logout();
SELECT dbt.eq((SELECT upcoming_at_business FROM private.account_open_obligations(dbt.id('ownz'))), 0,
  'future business appointments do not block the owner''s deletion request');
SELECT dbt.eq((SELECT upcoming_at_business FROM private.account_open_obligations(dbt.id('ownd'))), 1,
  'a future Rango booking still does');

ROLLBACK;
