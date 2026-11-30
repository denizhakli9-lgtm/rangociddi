-- 5. One calendar for both channels. A business appointment 14:00-15:00 for employee E blocks the Rango slots and
--    other business entries; hours, breaks, blocks and live holds apply to business entries; an appointment marked
--    "Tamamlandı" before its end still blocks the rest of its slot for both flows. The "Saati değiştir" grid uses the
--    moved appointment's own duration and service, also after the service was shortened or deactivated.
SET client_min_messages = warning;
BEGIN;
SELECT dbt.settings('test');
SELECT dbt.set('own', dbt.new_user('own@s5.test', 'Selin Aydın', '+905324445555', 'business'));
SELECT dbt.set('cus', dbt.new_user('cus@s5.test', 'Ece Yılmaz', '+905321119999'));
SELECT dbt.set('cus2', dbt.new_user('cus2@s5.test', 'Can Demir', '+905339990000'));
SELECT dbt.set('biz', dbt.new_business(dbt.id('own'), 'Takvim Salon'));
SELECT dbt.set('svc', dbt.new_service(dbt.id('biz'), 'Saç Kesimi', 600, 60));
SELECT dbt.set('e', dbt.new_employee(dbt.id('biz'), 'Mert Yıldız', ARRAY[dbt.id('svc')]));
SELECT dbt.set('f', dbt.new_employee(dbt.id('biz'), 'Ayşe Koç', ARRAY[dbt.id('svc')]));
SELECT dbt.set('d1', dbt.day(1)::text);
CREATE OR REPLACE FUNCTION pg_temp.manual(p_emp uuid, p_at timestamptz, p_completed boolean DEFAULT false) RETURNS uuid LANGUAGE sql AS $$
  SELECT public.business_create_appointment(dbt.id('biz'), dbt.id('svc'), p_emp, p_at, gen_random_uuid(), NULL, 'Telefon Müşterisi',
    NULL, '', false, p_completed)
$$;
CREATE OR REPLACE FUNCTION pg_temp.manual_sql(p_emp uuid, p_at timestamptz, p_completed boolean DEFAULT false) RETURNS text LANGUAGE sql AS $$
  SELECT format('SELECT pg_temp.manual(%L, %L, %L)', p_emp, p_at, p_completed)
$$;
CREATE OR REPLACE FUNCTION pg_temp.offered(p_emp uuid, p_at timestamptz) RETURNS boolean LANGUAGE sql AS $$
  SELECT EXISTS (SELECT 1 FROM public.get_available_slots(dbt.id('svc'), p_emp, (p_at AT TIME ZONE 'Europe/Istanbul')::date)
                 WHERE slot_start = p_at AND slot_employee_id = p_emp)
$$;

-- Business appointment 14:00-15:00 for E tomorrow.
SELECT dbt.login(dbt.id('own'));
SELECT dbt.set('m1', pg_temp.manual(dbt.id('e'), dbt.at(dbt.v('d1')::date, '14:00')));

-- Rango side: 14:00 and 14:30 are gone for E (13:30 too: 60-minute service), 15:00 is free; F unaffected.
SELECT dbt.login(dbt.id('cus'));
SELECT dbt.ok(NOT pg_temp.offered(dbt.id('e'), dbt.at(dbt.v('d1')::date, '14:00')), 'Rango slot 14:00 excluded');
SELECT dbt.ok(NOT pg_temp.offered(dbt.id('e'), dbt.at(dbt.v('d1')::date, '14:30')), 'Rango slot 14:30 excluded');
SELECT dbt.ok(NOT pg_temp.offered(dbt.id('e'), dbt.at(dbt.v('d1')::date, '13:30')), 'Rango slot 13:30 excluded');
SELECT dbt.ok(pg_temp.offered(dbt.id('e'), dbt.at(dbt.v('d1')::date, '15:00')), 'Rango slot 15:00 offered');
SELECT dbt.ok(pg_temp.offered(dbt.id('f'), dbt.at(dbt.v('d1')::date, '14:00')), 'other employee still free at 14:00');
SELECT dbt.expect_error(format('SELECT public.create_appointment(%L, %L, %L, %L)', dbt.id('svc'), dbt.id('e'),
  dbt.at(dbt.v('d1')::date, '14:00'), ''), 'VEYRA_SLOT_TAKEN', 'Rango booking on the business appointment');

-- Business side.
SELECT dbt.login(dbt.id('own'));
SELECT dbt.expect_error(pg_temp.manual_sql(dbt.id('e'), dbt.at(dbt.v('d1')::date, '14:30')), 'VEYRA_SLOT_TAKEN', 'second business entry at 14:30');
SELECT dbt.expect_error(pg_temp.manual_sql(dbt.id('e'), dbt.at(dbt.v('d1')::date, '07:00')), 'VEYRA_OUTSIDE_HOURS', 'before opening');
SELECT dbt.expect_error(pg_temp.manual_sql(dbt.id('e'), dbt.at(dbt.v('d1')::date, '21:30')), 'VEYRA_OUTSIDE_HOURS', 'runs past closing');
SELECT dbt.expect_error(pg_temp.manual_sql(dbt.id('e'), dbt.at(dbt.v('d1')::date, '23:30')), 'VEYRA_OUTSIDE_HOURS', 'crosses midnight');
SELECT dbt.expect_error(pg_temp.manual_sql(dbt.id('e'), dbt.at(dbt.v('d1')::date, '15:00') + interval '30 seconds'), 'VEYRA_INVALID_INPUT',
  'start not on a whole minute');
SELECT dbt.expect_error(pg_temp.manual_sql(dbt.id('e'), dbt.at(dbt.day(61), '10:00')), 'VEYRA_TOO_FAR', 'beyond the booking horizon');
SELECT dbt.expect_error(pg_temp.manual_sql(dbt.id('e'), dbt.at(dbt.day(-31), '10:00'), true), 'VEYRA_PAST_TIME', 'more than 30 days back');
SELECT dbt.expect_error(pg_temp.manual_sql(dbt.id('e'), dbt.at(dbt.v('d1')::date, '16:00'), true), 'VEYRA_TOO_EARLY',
  'cannot save a future visit as completed');
-- Walk-in at an arbitrary minute (no grid), back to back with the 14:00 appointment.
SELECT dbt.set('m2', pg_temp.manual(dbt.id('e'), dbt.at(dbt.v('d1')::date, '15:00')));
SELECT dbt.set('m3', pg_temp.manual(dbt.id('e'), dbt.at(dbt.v('d1')::date, '16:10')));
-- Break 12:00-13:00 on that weekday.
SELECT dbt.logout();
UPDATE working_hours SET break_start = '12:00', break_end = '13:00'
WHERE business_id = dbt.id('biz') AND weekday = extract(isodow FROM dbt.v('d1')::date)::int;
SELECT dbt.login(dbt.id('own'));
SELECT dbt.expect_error(pg_temp.manual_sql(dbt.id('e'), dbt.at(dbt.v('d1')::date, '11:30')), 'VEYRA_OUTSIDE_HOURS', 'overlaps the break');
-- Owner closes 18:00-19:00 for E (existing direct insert path) and 20:00-21:00 for everyone.
INSERT INTO time_slots (business_id, employee_id, starts_at, ends_at, reason)
VALUES (dbt.id('biz'), dbt.id('e'), dbt.at(dbt.v('d1')::date, '18:00'), dbt.at(dbt.v('d1')::date, '19:00'), 'Eğitim'),
       (dbt.id('biz'), NULL, dbt.at(dbt.v('d1')::date, '20:00'), dbt.at(dbt.v('d1')::date, '21:00'), 'Bakım');
SELECT dbt.expect_error(pg_temp.manual_sql(dbt.id('e'), dbt.at(dbt.v('d1')::date, '18:00')), 'VEYRA_SLOT_BLOCKED', 'in a block');
SELECT dbt.expect_error(pg_temp.manual_sql(dbt.id('e'), dbt.at(dbt.v('d1')::date, '17:30')), 'VEYRA_SLOT_BLOCKED', 'runs into a block');
SELECT dbt.expect_error(pg_temp.manual_sql(dbt.id('f'), dbt.at(dbt.v('d1')::date, '20:30')), 'VEYRA_SLOT_BLOCKED', 'business-wide block');

-- The owner's own grid (business_free_slots, 15-minute step).
SELECT dbt.set('grid', (SELECT jsonb_agg(to_char(slot_start AT TIME ZONE 'Europe/Istanbul', 'HH24:MI') ORDER BY slot_start)
                        FROM public.business_free_slots(dbt.id('biz'), dbt.id('svc'), dbt.id('e'), dbt.v('d1')::date)));
SELECT dbt.ok(NOT (dbt.j('grid') ? '14:00') AND NOT (dbt.j('grid') ? '14:45') AND NOT (dbt.j('grid') ? '11:15')
              AND NOT (dbt.j('grid') ? '17:15') AND NOT (dbt.j('grid') ? '21:15'), 'grid leaves out taken, break, blocked and late times');
SELECT dbt.ok(dbt.j('grid') ? '08:00' AND dbt.j('grid') ? '13:00' AND dbt.j('grid') ? '19:00', 'grid offers free times');
SELECT dbt.ok((SELECT count(DISTINCT employee_id) FROM public.business_free_slots(dbt.id('biz'), dbt.id('svc'), NULL, dbt.v('d1')::date)) = 2,
  '"Fark etmez": both employees');
SELECT dbt.ok((SELECT count(*) FROM public.business_free_slots(dbt.id('biz'), dbt.id('svc'), dbt.id('e'), dbt.day(-2))) = 0,
  'past day without p_include_past: nothing');
SELECT dbt.ok((SELECT count(*) FROM public.business_free_slots(dbt.id('biz'), dbt.id('svc'), dbt.id('e'), dbt.day(-2), 15, true)) > 0,
  'past day with p_include_past: times offered');
SELECT dbt.expect_error(format('SELECT * FROM public.business_free_slots(%L, %L, %L, %L, 3)', dbt.id('biz'), dbt.id('svc'), dbt.id('e'), dbt.v('d1')),
  'VEYRA_INVALID_INPUT', 'step outside 5..60');

-- Back-dated walk-in saved as completed; a second entry over it is refused.
SELECT dbt.set('past', pg_temp.manual(dbt.id('e'), dbt.at(dbt.day(-2), '10:00'), true));
SELECT dbt.eq((SELECT status FROM appointments WHERE id = dbt.id('past')), 'completed', 'past visit saved as completed');
SELECT dbt.expect_error(pg_temp.manual_sql(dbt.id('e'), dbt.at(dbt.day(-2), '10:30'), true), 'VEYRA_SLOT_TAKEN', 'overlaps a completed visit');

-- Reschedule: move m1 to F at 14:00; E's 14:00 is free again.
SELECT dbt.set('rk', gen_random_uuid());
SELECT public.business_reschedule_appointment(dbt.id('m1'), dbt.id('f'), dbt.at(dbt.v('d1')::date, '14:00'), dbt.id('rk'));
SELECT public.business_reschedule_appointment(dbt.id('m1'), dbt.id('f'), dbt.at(dbt.v('d1')::date, '14:00'), dbt.id('rk'));  -- retry
SELECT dbt.ok((SELECT employee_id = dbt.id('f') AND employee_name = 'Ayşe Koç' AND ends_at = starts_at + interval '60 minutes'
               FROM appointments WHERE id = dbt.id('m1')), 'moved to Ayşe, same duration');
SELECT dbt.expect_error(format('SELECT public.business_reschedule_appointment(%L, %L, %L, %L)', dbt.id('m2'), dbt.id('f'),
  dbt.at(dbt.v('d1')::date, '14:30'), gen_random_uuid()), 'VEYRA_SLOT_TAKEN', 'reschedule onto another appointment');
SELECT dbt.login(dbt.id('cus'));
SELECT dbt.ok(pg_temp.offered(dbt.id('e'), dbt.at(dbt.v('d1')::date, '13:00')), 'E free at 13:00 after the move');
SELECT dbt.ok(pg_temp.offered(dbt.id('e'), dbt.at(dbt.v('d1')::date, '14:00')), 'E free at 14:00 after the move');

-- Live payment hold of a Rango customer blocks a business entry; once expired it does not.
SELECT dbt.logout();
UPDATE businesses SET deposit_type = 'fixed', deposit_value = 100 WHERE id = dbt.id('biz');
SELECT dbt.login(dbt.id('cus2'));
SELECT dbt.set('hold', public.create_appointment(dbt.id('svc'), dbt.id('f'), dbt.at(dbt.v('d1')::date, '17:00'), ''));
SELECT dbt.login(dbt.id('own'));
SELECT dbt.expect_error(pg_temp.manual_sql(dbt.id('f'), dbt.at(dbt.v('d1')::date, '17:00')), 'VEYRA_SLOT_TAKEN', 'live hold blocks');
SELECT dbt.logout();
UPDATE appointments SET created_at = now() - interval '20 minutes' WHERE id = dbt.id('hold');
SELECT dbt.login(dbt.id('own'));
SELECT dbt.set('m4', pg_temp.manual(dbt.id('f'), dbt.at(dbt.v('d1')::date, '17:00')));
SELECT dbt.logout();
SELECT dbt.eq((SELECT status FROM appointments WHERE id = dbt.id('hold')), 'cancelled', 'expired hold released before the insert');

-- "Tamamlandı" before the end: the rest of the slot stays busy for both flows.
SELECT dbt.login(dbt.id('own'));
SELECT dbt.set('early', pg_temp.manual(dbt.id('f'), dbt.at(dbt.v('d1')::date, '10:00')));
SELECT dbt.logout();
SELECT dbt.move(dbt.id('early'), date_trunc('minute', now()) - interval '1 minute');
SELECT dbt.login(dbt.id('own'));
SELECT public.business_update_appointment(dbt.id('early'), 'complete');
SELECT dbt.logout();
-- (moved back to tomorrow 10:00-11:00, still completed: a visit marked done before its end)
SELECT dbt.move(dbt.id('early'), dbt.at(dbt.v('d1')::date, '10:00'));
SELECT dbt.eq((SELECT status FROM appointments WHERE id = dbt.id('early')), 'completed', 'completed early');
SELECT dbt.login(dbt.id('cus'));
SELECT dbt.ok(NOT pg_temp.offered(dbt.id('f'), dbt.at(dbt.v('d1')::date, '10:00')), 'Rango: 10:00 still busy');
SELECT dbt.ok(NOT pg_temp.offered(dbt.id('f'), dbt.at(dbt.v('d1')::date, '10:30')), 'Rango: 10:30 still busy');
SELECT dbt.ok(pg_temp.offered(dbt.id('f'), dbt.at(dbt.v('d1')::date, '11:00')), 'Rango: 11:00 free');
SELECT dbt.expect_error(format('SELECT public.create_appointment(%L, %L, %L, %L)', dbt.id('svc'), dbt.id('f'),
  dbt.at(dbt.v('d1')::date, '10:30'), ''), 'VEYRA_SLOT_TAKEN', 'Rango booking into an early-completed slot');
SELECT dbt.login(dbt.id('own'));
SELECT dbt.expect_error(pg_temp.manual_sql(dbt.id('f'), dbt.at(dbt.v('d1')::date, '10:30')), 'VEYRA_SLOT_TAKEN',
  'business entry into an early-completed slot');
SELECT dbt.logout();

-- "Saati değiştir": a 60-minute appointment at 10:00, the next one at 12:00; then the service becomes 30 minutes.
SELECT dbt.set('d3', dbt.day(3)::text);
SELECT dbt.login(dbt.id('own'));
SELECT dbt.set('mv', pg_temp.manual(dbt.id('e'), dbt.at(dbt.v('d3')::date, '10:00')));
SELECT dbt.set('nx', pg_temp.manual(dbt.id('e'), dbt.at(dbt.v('d3')::date, '12:00')));
SELECT dbt.logout();
UPDATE services SET duration_minutes = 30 WHERE id = dbt.id('svc');
SELECT dbt.set('svc2', dbt.new_service(dbt.id('biz'), 'Sakal', 200, 15));
CREATE OR REPLACE FUNCTION pg_temp.grid(p_exclude uuid) RETURNS jsonb LANGUAGE sql AS $$
  SELECT coalesce(jsonb_agg(to_char(slot_start AT TIME ZONE 'Europe/Istanbul', 'HH24:MI') ORDER BY slot_start), '[]'::jsonb)
  FROM public.business_free_slots(dbt.id('biz'), dbt.id('svc'), dbt.id('e'), dbt.v('d3')::date, 15, false, p_exclude)
$$;
SELECT dbt.login(dbt.id('own'));
SELECT dbt.set('mg', pg_temp.grid(dbt.id('mv')));
SELECT dbt.ok(dbt.j('mg') ? '10:00' AND dbt.j('mg') ? '11:00' AND dbt.j('mg') ? '21:00', 'move grid: own time and 60-minute gaps');
SELECT dbt.ok(NOT (dbt.j('mg') ? '11:15') AND NOT (dbt.j('mg') ? '11:30') AND NOT (dbt.j('mg') ? '21:15'),
  'move grid: times where 60 minutes do not fit are left out');
SELECT dbt.ok(pg_temp.grid(NULL) ? '11:30', 'control: a new entry uses the new 30 minutes');
SELECT public.business_reschedule_appointment(dbt.id('mv'), dbt.id('e'), dbt.at(dbt.v('d3')::date, '11:00'), gen_random_uuid());
SELECT dbt.ok((SELECT ends_at = dbt.at(dbt.v('d3')::date, '12:00') FROM appointments WHERE id = dbt.id('mv')),
  'the offered 11:00 is accepted, moved with its 60 minutes');
SELECT dbt.logout();
UPDATE services SET is_active = false WHERE id = dbt.id('svc');
SELECT dbt.login(dbt.id('own'));
SELECT dbt.ok(pg_temp.grid(dbt.id('mv')) ? '09:00', 'inactive service: the move grid still works');
SELECT dbt.expect_error(format('SELECT * FROM public.business_free_slots(%L, %L, %L, %L)', dbt.id('biz'), dbt.id('svc'), dbt.id('e'), dbt.v('d3')),
  'VEYRA_NOT_FOUND', 'inactive service: no grid for a new entry');
SELECT dbt.expect_error(format('SELECT * FROM public.business_free_slots(%L, %L, %L, %L, 15, false, %L)', dbt.id('biz'), dbt.id('svc2'),
  dbt.id('e'), dbt.v('d3'), dbt.id('mv')), 'VEYRA_INVALID_INPUT', 'move grid with another service');
SELECT dbt.expect_error(format('SELECT * FROM public.business_free_slots(%L, %L, %L, %L, 15, false, %L)', dbt.id('biz'), dbt.id('svc'),
  dbt.id('e'), dbt.v('d3'), dbt.id('hold')), 'VEYRA_NOT_FOUND', 'move grid for a Rango booking');
SELECT dbt.logout();
ROLLBACK;
