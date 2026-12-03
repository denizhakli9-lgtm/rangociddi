/*
  # Price ranges for services (aralıklı fiyat) and the final price at completion (kesin hizmet bedeli)

  Some services have no fixed price (hair length, extra work...). A business can now list a service
  as a range, e.g. 500 – 1.000 ₺. Fixed-price services and every existing row keep working exactly as
  before: a NULL upper bound means a fixed price.

  1. Services
     - `services.price_max`: upper bound of the range (NULL = fixed price). `price` stays the lower bound,
       so `businesses.min_price`, search, sorting and every "from" price keep their meaning.
     - A trigger stores an upper bound equal to the price as a fixed price and rejects an inverted range
       with VEYRA_INVALID_INPUT_PRICE_RANGE (old app builds show their family message "Girilen bilgiler
       geçersiz."). The CHECK is the backstop for any other writer.
  2. Booking (create_appointment)
     - The range is copied onto the appointment (`price_min`, `price_max`). The deposit is still computed
       from the lower bound; `total_price` starts at the lower bound and `remaining_amount` = lower - deposit.
     - New optional parameters `p_price` / `p_price_max`: the price the customer was shown. A new client
       always sends them; when the service's price or range changed since the page loaded the booking is
       refused (VEYRA_PRICE_CHANGED) instead of being made at a price the customer did not see.
     - Builds from before price ranges send no price and show only the lower bound as a fixed price: they
       cannot book a range service (VEYRA_TERMS_VERSION_PRICE_RANGE; old builds say "sayfayı yenileyip
       tekrar deneyin", which on the web loads the new version). Fixed-price services are unaffected.
  3. Sale consent (record_sale_consent)
     - The consent snapshot also stores the range (`price_max`, `pay_at_business_max`), and a range
       booking needs the sale terms version that describes ranges (2026-12-03 or later).
  4. Completion (business_update_appointment 'complete')
     - Range bookings need the final price the business actually charged (`p_final_price`): at least the
       lower bound; above the upper bound only with an explanation (`p_price_note`, 3-300 characters) that
       the customer sees. `total_price` becomes the final price and `remaining_amount` = final - deposit,
       so every screen and old app build shows what was actually charged; `final_price_at` marks it.
     - The commission is computed from the final price (commission_records.total_amount).
     - The customer is told the final price and how to object ("Hizmet bedeli kesinleşti"). This notice and
       the review request link to /randevularim?sekme=gecmis: a completed booking is on the Geçmiş tab.
     - Fixed-price bookings: unchanged. Old business builds cannot complete a range booking (they cannot
       send a final price): VEYRA_INVALID_INPUT_FINAL_PRICE.
  5. Corrections (admin_set_final_price)
     - After a customer objection a Rango admin can correct the final price of a completed range booking
       while its commission is still pending (an invoiced or paid one is first set back to pending with
       admin_set_commission_status); the commission is recalculated, customer and owner are told.
     - p_note NULL keeps the business's explanation the customer already saw ('' clears it); final_price_at
       keeps the completion time. A call that changes nothing writes nothing and notifies nobody.
     - Every final price (entered or corrected) is logged in `private.final_price_changes`.

  Do not re-run older definitions of these functions after this file (e.g. 20261114200000 or
  20261124150000): that would add the old signature beside the new one, and PostgREST would refuse every
  call as ambiguous (PGRST203). To go back, DROP the new signatures first.

  The file can be re-run: the old signatures are dropped if present, the new ones are created or replaced.

  Function signatures change (new parameters with defaults), so the old functions are DROPPED and created
  again in this transaction: an overload would make PostgREST's named-argument calls ambiguous (PGRST203)
  for old and new clients alike. Calls that send only the old arguments keep working.
*/

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
-- Turkish amount for notification texts: 1.250 / 1.250,50 (to_char's ',' is a literal, not the locale).
CREATE OR REPLACE FUNCTION private.format_tl(p numeric)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT replace(to_char(trunc(p), 'FM999,999,990'), ',', '.')
    || CASE WHEN p <> trunc(p) THEN ',' || lpad(round((p - trunc(p)) * 100)::int::text, 2, '0') ELSE '' END;
$$;
REVOKE EXECUTE ON FUNCTION private.format_tl(numeric) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 1. Services: upper bound of the price
-- ---------------------------------------------------------------------------
ALTER TABLE public.services ADD COLUMN IF NOT EXISTS price_max numeric(10,2);
ALTER TABLE public.services DROP CONSTRAINT IF EXISTS services_price_max_check;
ALTER TABLE public.services ADD CONSTRAINT services_price_max_check
  CHECK (price_max IS NULL OR (price_max > price AND price_max <= 1000000));
COMMENT ON COLUMN public.services.price_max IS
  'Upper bound of a price range (NULL = fixed price). price is the lower bound; the deposit is computed from it.';

CREATE OR REPLACE FUNCTION private.normalize_service_price_range()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = private, public
AS $$
BEGIN
  IF NEW.price_max IS NOT NULL THEN
    -- "500 – 500" is a fixed price: one representation only.
    IF NEW.price_max = NEW.price THEN
      NEW.price_max := NULL;
    ELSIF NEW.price_max < NEW.price OR NEW.price_max > 1000000 THEN
      RAISE EXCEPTION 'VEYRA_INVALID_INPUT_PRICE_RANGE';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION private.normalize_service_price_range() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS services_price_range ON public.services;
CREATE TRIGGER services_price_range BEFORE INSERT OR UPDATE OF price, price_max ON public.services
  FOR EACH ROW EXECUTE FUNCTION private.normalize_service_price_range();

-- ---------------------------------------------------------------------------
-- 2. Appointments: range snapshot and final price
-- ---------------------------------------------------------------------------
ALTER TABLE public.appointments
  ADD COLUMN IF NOT EXISTS price_min numeric(10,2),
  ADD COLUMN IF NOT EXISTS price_max numeric(10,2),
  ADD COLUMN IF NOT EXISTS final_price_at timestamptz,
  ADD COLUMN IF NOT EXISTS final_price_note text;
COMMENT ON COLUMN public.appointments.price_min IS 'Range bookings: lower bound of the service price at booking (NULL = fixed price).';
COMMENT ON COLUMN public.appointments.price_max IS 'Range bookings: upper bound of the service price at booking (NULL = fixed price).';
COMMENT ON COLUMN public.appointments.final_price_at IS 'Range bookings: when the final price was entered; total_price is then the final price.';
COMMENT ON COLUMN public.appointments.final_price_note IS 'Range bookings: the business''s explanation of the final price (required above price_max), shown to the customer.';

ALTER TABLE public.appointments DROP CONSTRAINT IF EXISTS appointments_price_range_check;
ALTER TABLE public.appointments ADD CONSTRAINT appointments_price_range_check CHECK (
  (price_min IS NULL AND price_max IS NULL AND final_price_at IS NULL AND final_price_note IS NULL)
  OR (price_min IS NOT NULL AND price_max > price_min AND total_price >= price_min)
);
ALTER TABLE public.appointments DROP CONSTRAINT IF EXISTS appointments_final_price_note_check;
ALTER TABLE public.appointments ADD CONSTRAINT appointments_final_price_note_check CHECK (
  (final_price_note IS NULL OR char_length(final_price_note) BETWEEN 3 AND 300)
  AND (final_price_at IS NULL OR total_price <= price_max OR final_price_note IS NOT NULL)
);

-- Who entered or changed a final price, from what to what. Evidence for objections; never shown to clients.
CREATE TABLE IF NOT EXISTS private.final_price_changes (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  appointment_id uuid NOT NULL,
  changed_by uuid,
  source text NOT NULL CHECK (source IN ('complete', 'admin')),
  old_total numeric(10,2),
  new_total numeric(10,2) NOT NULL,
  new_note text,
  changed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS final_price_changes_appointment_idx ON private.final_price_changes (appointment_id);
REVOKE ALL ON private.final_price_changes FROM PUBLIC, anon, authenticated;
ALTER TABLE private.final_price_changes ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- 3. Sale consent snapshot: the range the customer accepted
-- ---------------------------------------------------------------------------
ALTER TABLE public.sale_consents
  ADD COLUMN IF NOT EXISTS price_max numeric(10,2),
  ADD COLUMN IF NOT EXISTS pay_at_business_max numeric(10,2);
COMMENT ON COLUMN public.sale_consents.price_max IS 'Range bookings: upper bound shown in the pre-contract information (total_price is the lower bound).';
COMMENT ON COLUMN public.sale_consents.pay_at_business_max IS 'Range bookings: upper bound of the amount payable at the business.';

CREATE OR REPLACE FUNCTION private.record_sale_consent(p_appointment uuid, p_version text, p_locale text DEFAULT 'tr'::text)
RETURNS timestamp with time zone
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'private', 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_settings platform_settings%ROWTYPE;
  v_appt appointments%ROWTYPE;
  v_business businesses%ROWTYPE;
  v_version_date date;
  v_at timestamptz;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'VEYRA_AUTH_REQUIRED'; END IF;
  PERFORM private.assert_active_member();

  IF p_version IS NULL OR p_version !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}(\.[2-9])?$' THEN RAISE EXCEPTION 'VEYRA_TERMS_VERSION'; END IF;
  BEGIN
    v_version_date := left(p_version, 10)::date;
  EXCEPTION WHEN others THEN
    RAISE EXCEPTION 'VEYRA_TERMS_VERSION';
  END;
  IF v_version_date < date '2026-11-20' OR v_version_date > (now() AT TIME ZONE 'Europe/Istanbul')::date + 31 THEN
    RAISE EXCEPTION 'VEYRA_TERMS_VERSION';
  END IF;
  IF p_locale IS NULL OR p_locale NOT IN ('tr', 'en') THEN RAISE EXCEPTION 'VEYRA_INVALID_INPUT'; END IF;

  SELECT * INTO v_settings FROM platform_settings WHERE id = 1;
  SELECT * INTO v_appt FROM appointments WHERE id = p_appointment AND customer_id = v_uid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'VEYRA_NOT_FOUND'; END IF;
  IF v_appt.status <> 'pending_payment' THEN RAISE EXCEPTION 'VEYRA_INVALID_STATE'; END IF;
  -- A range booking needs the sale terms that describe price ranges (older builds show a fixed price).
  IF v_appt.price_max IS NOT NULL AND v_version_date < date '2026-12-03' THEN
    RAISE EXCEPTION 'VEYRA_TERMS_VERSION_PRICE_RANGE';
  END IF;
  SELECT * INTO v_business FROM businesses WHERE id = v_appt.business_id;

  INSERT INTO sale_consents AS s (
    appointment_id, customer_id, business_id, sale_terms_version, consent_locale, payment_provider, payment_mode,
    business_name, business_address, service_name, employee_name, starts_at, duration_minutes,
    total_price, deposit_amount, pay_at_business, cancellation_hours, accepted_at,
    price_max, pay_at_business_max
  ) VALUES (
    v_appt.id, v_uid, v_appt.business_id, p_version, p_locale, 'PAYTR', v_settings.payment_mode,
    coalesce(v_business.name, ''),
    concat_ws(', ', nullif(v_business.address, ''), nullif(v_business.district, ''), nullif(v_business.city, '')),
    v_appt.service_name, coalesce(v_appt.employee_name, ''), v_appt.starts_at, v_appt.duration_minutes,
    v_appt.total_price, v_appt.deposit_amount,
    CASE WHEN v_settings.payment_mode = 'test' THEN v_appt.total_price ELSE v_appt.remaining_amount END,
    coalesce(v_appt.cancellation_hours, v_business.cancellation_hours), now(),
    v_appt.price_max,
    CASE WHEN v_appt.price_max IS NULL THEN NULL
         WHEN v_settings.payment_mode = 'test' THEN v_appt.price_max
         ELSE v_appt.price_max - v_appt.deposit_amount END
  )
  ON CONFLICT (appointment_id) DO UPDATE SET
    sale_terms_version = EXCLUDED.sale_terms_version,
    consent_locale = EXCLUDED.consent_locale,
    payment_provider = EXCLUDED.payment_provider,
    payment_mode = EXCLUDED.payment_mode,
    business_name = EXCLUDED.business_name,
    business_address = EXCLUDED.business_address,
    service_name = EXCLUDED.service_name,
    employee_name = EXCLUDED.employee_name,
    starts_at = EXCLUDED.starts_at,
    duration_minutes = EXCLUDED.duration_minutes,
    total_price = EXCLUDED.total_price,
    deposit_amount = EXCLUDED.deposit_amount,
    pay_at_business = EXCLUDED.pay_at_business,
    cancellation_hours = EXCLUDED.cancellation_hours,
    accepted_at = EXCLUDED.accepted_at,
    price_max = EXCLUDED.price_max,
    pay_at_business_max = EXCLUDED.pay_at_business_max
  RETURNING s.accepted_at INTO v_at;

  RETURN v_at;
END;
$function$;
REVOKE ALL ON FUNCTION private.record_sale_consent(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.record_sale_consent(uuid, text, text) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. Booking: copy the range, refuse a price the customer did not see
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.create_appointment(uuid, uuid, timestamptz, text);
DROP FUNCTION IF EXISTS private.create_appointment(uuid, uuid, timestamptz, text);

CREATE OR REPLACE FUNCTION private.create_appointment(
  p_service uuid, p_employee uuid, p_starts_at timestamp with time zone, p_note text DEFAULT ''::text,
  p_price numeric DEFAULT NULL, p_price_max numeric DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'private', 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_settings platform_settings%ROWTYPE;
  v_service services%ROWTYPE;
  v_business businesses%ROWTYPE;
  v_employee employees%ROWTYPE;
  v_deposit numeric(10,2);
  v_id uuid;
  v_status text;
  v_same_day boolean;
  v_holds int;
  v_active int;
  v_recent int;
  v_here int;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'VEYRA_AUTH_REQUIRED'; END IF;
  PERFORM private.assert_active_member();
  IF NOT private.has_role('customer') THEN RAISE EXCEPTION 'VEYRA_CUSTOMER_ONLY'; END IF;
  IF p_starts_at IS NULL OR char_length(coalesce(p_note, '')) > 500 THEN RAISE EXCEPTION 'VEYRA_INVALID_INPUT'; END IF;

  SELECT * INTO v_settings FROM platform_settings WHERE id = 1;
  SELECT * INTO v_service FROM services WHERE id = p_service AND is_active;
  IF NOT FOUND THEN RAISE EXCEPTION 'VEYRA_NOT_FOUND'; END IF;
  -- The price the customer was shown. Builds from before price ranges send none and would present the
  -- lower bound as a fixed price, so they cannot book a range service; fixed prices work as before.
  IF p_price IS NULL THEN
    IF v_service.price_max IS NOT NULL THEN RAISE EXCEPTION 'VEYRA_TERMS_VERSION_PRICE_RANGE'; END IF;
  ELSIF p_price <> v_service.price OR p_price_max IS DISTINCT FROM v_service.price_max THEN
    RAISE EXCEPTION 'VEYRA_PRICE_CHANGED';
  END IF;
  SELECT * INTO v_business FROM businesses WHERE id = v_service.business_id AND status = 'approved';
  IF NOT FOUND THEN RAISE EXCEPTION 'VEYRA_NOT_FOUND'; END IF;
  -- Owner decision: demo businesses (no owner account) stay visible but take no bookings.
  IF v_business.owner_id IS NULL THEN RAISE EXCEPTION 'VEYRA_BOOKING_CLOSED'; END IF;
  SELECT * INTO v_employee FROM employees WHERE id = p_employee AND business_id = v_business.id AND is_active;
  IF NOT FOUND THEN RAISE EXCEPTION 'VEYRA_NOT_FOUND'; END IF;

  -- BL-03 / DB-03: one booking attempt at a time per customer, bounded holds and bookings.
  PERFORM pg_advisory_xact_lock(hashtextextended('rango-booking:' || v_uid::text, 0));
  SELECT
    count(*) FILTER (WHERE a.status = 'pending_payment'
                       AND a.created_at > now() - make_interval(mins => v_settings.pending_payment_minutes)),
    count(*) FILTER (WHERE a.status IN ('pending_approval', 'confirmed') AND a.starts_at > now()),
    count(*) FILTER (WHERE a.created_at > now() - interval '24 hours'),
    count(*) FILTER (WHERE a.business_id = v_business.id
                       AND a.status IN ('pending_approval', 'confirmed') AND a.starts_at > now())
  INTO v_holds, v_active, v_recent, v_here
  FROM appointments a
  WHERE a.customer_id = v_uid;
  IF v_holds >= 2 OR v_active >= 6 OR v_recent >= 10 OR v_here >= 3 THEN
    RAISE EXCEPTION 'VEYRA_LIMIT';
  END IF;

  PERFORM release_expired_holds(p_employee);

  IF NOT EXISTS (
    SELECT 1 FROM get_available_slots(p_service, p_employee, (p_starts_at AT TIME ZONE 'Europe/Istanbul')::date, NULL) g
    WHERE g.slot_start = p_starts_at AND g.slot_employee_id = p_employee
  ) THEN
    RAISE EXCEPTION 'VEYRA_SLOT_TAKEN';
  END IF;

  -- The deposit is computed from the (lower) price, also for a range.
  IF v_business.deposit_type = 'percentage' THEN
    v_deposit := round(v_service.price * v_business.deposit_value / 100, 2);
  ELSE
    v_deposit := least(v_business.deposit_value, v_service.price);
  END IF;

  -- BL-02 / F04: same-day (Istanbul) bookings always wait for the owner's approval.
  v_same_day := (p_starts_at AT TIME ZONE 'Europe/Istanbul')::date = (now() AT TIME ZONE 'Europe/Istanbul')::date;
  v_status := CASE WHEN v_deposit > 0 THEN 'pending_payment'
                   WHEN v_business.auto_confirm AND NOT v_same_day THEN 'confirmed'
                   ELSE 'pending_approval' END;

  BEGIN
    INSERT INTO appointments (customer_id, business_id, service_id, employee_id, starts_at, ends_at, status,
      service_name, employee_name, duration_minutes, total_price, deposit_amount, remaining_amount, customer_note,
      cancellation_hours, price_min, price_max)
    VALUES (v_uid, v_business.id, v_service.id, v_employee.id, p_starts_at,
      p_starts_at + make_interval(mins => v_service.duration_minutes), v_status,
      v_service.name, v_employee.full_name, v_service.duration_minutes, v_service.price, v_deposit,
      v_service.price - v_deposit, coalesce(p_note, ''), v_business.cancellation_hours,
      CASE WHEN v_service.price_max IS NOT NULL THEN v_service.price END, v_service.price_max)
    RETURNING id INTO v_id;
  EXCEPTION WHEN exclusion_violation THEN
    RAISE EXCEPTION 'VEYRA_SLOT_TAKEN';
  END;

  INSERT INTO payments (appointment_id, customer_id, business_id, amount, status, provider, paid_at)
  VALUES (v_id, v_uid, v_business.id, v_deposit,
    CASE WHEN v_deposit > 0 THEN 'pending' ELSE 'paid' END,
    v_settings.payment_provider,
    CASE WHEN v_deposit > 0 THEN NULL ELSE now() END);

  IF v_status <> 'pending_payment' THEN
    UPDATE businesses SET booking_count = booking_count + 1 WHERE id = v_business.id;
    PERFORM notify(v_uid, 'appointment_confirmed',
      CASE WHEN v_status = 'confirmed' THEN 'Randevunuz onaylandı' ELSE 'Randevu talebiniz alındı' END,
      v_business.name || ' - ' || v_service.name || ', ' || to_char(p_starts_at AT TIME ZONE 'Europe/Istanbul', 'DD.MM.YYYY HH24:MI')
      || CASE WHEN v_status = 'pending_approval' THEN '. Randevunuz işletme onayından sonra kesinleşir.' ELSE '' END,
      '/randevularim');
    PERFORM notify(v_business.owner_id, 'new_booking',
      CASE WHEN v_status = 'confirmed' THEN 'Yeni randevu' ELSE 'Onay bekleyen yeni randevu' END,
      v_service.name || ', ' || to_char(p_starts_at AT TIME ZONE 'Europe/Istanbul', 'DD.MM.YYYY HH24:MI'), '/isletme/randevular');
  END IF;

  RETURN v_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.create_appointment(
  p_service uuid, p_employee uuid, p_starts_at timestamp with time zone, p_note text DEFAULT ''::text,
  p_price numeric DEFAULT NULL, p_price_max numeric DEFAULT NULL
)
RETURNS uuid
LANGUAGE sql
SET search_path TO ''
AS $function$ SELECT private.create_appointment(p_service, p_employee, p_starts_at, p_note, p_price, p_price_max); $function$;

REVOKE ALL ON FUNCTION private.create_appointment(uuid, uuid, timestamptz, text, numeric, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.create_appointment(uuid, uuid, timestamptz, text, numeric, numeric) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.create_appointment(uuid, uuid, timestamptz, text, numeric, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_appointment(uuid, uuid, timestamptz, text, numeric, numeric) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 5. Completion: the final price of a range booking
-- ---------------------------------------------------------------------------
-- Checks a final price against the booking's own range; returns the trimmed note (NULL when empty).
CREATE OR REPLACE FUNCTION private.check_final_price(p_appt public.appointments, p_final numeric, p_note text)
RETURNS text
LANGUAGE plpgsql
SET search_path = private, public
AS $$
DECLARE
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
BEGIN
  IF p_final IS NULL OR p_final <> round(p_final, 2) OR p_final < p_appt.price_min OR p_final > 1000000 THEN
    RAISE EXCEPTION 'VEYRA_INVALID_INPUT_FINAL_PRICE';
  END IF;
  IF v_note IS NOT NULL AND char_length(v_note) NOT BETWEEN 3 AND 300 THEN
    RAISE EXCEPTION 'VEYRA_INVALID_INPUT_PRICE_NOTE';
  END IF;
  IF p_final > p_appt.price_max AND v_note IS NULL THEN
    RAISE EXCEPTION 'VEYRA_INVALID_INPUT_PRICE_NOTE';
  END IF;
  RETURN v_note;
END;
$$;
REVOKE EXECUTE ON FUNCTION private.check_final_price(public.appointments, numeric, text) FROM PUBLIC, anon, authenticated;

DROP FUNCTION IF EXISTS public.business_update_appointment(uuid, text, text);
DROP FUNCTION IF EXISTS private.business_update_appointment(uuid, text, text);

CREATE OR REPLACE FUNCTION private.business_update_appointment(
  p_appointment uuid, p_action text, p_reason text DEFAULT ''::text,
  p_final_price numeric DEFAULT NULL, p_price_note text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'private', 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_appt appointments%ROWTYPE;
  v_business businesses%ROWTYPE;
  v_rate numeric(5,2);
  v_when text;
  v_refund boolean;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_auto boolean;
  v_total numeric(10,2);
  v_note text;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'VEYRA_AUTH_REQUIRED'; END IF;
  PERFORM private.assert_active_member();
  IF char_length(coalesce(v_reason, '')) > 500 THEN RAISE EXCEPTION 'VEYRA_INVALID_INPUT'; END IF;
  -- A final price belongs to 'complete' only.
  IF p_action IS DISTINCT FROM 'complete' AND (p_final_price IS NOT NULL OR p_price_note IS NOT NULL) THEN
    RAISE EXCEPTION 'VEYRA_INVALID_INPUT';
  END IF;
  SELECT * INTO v_appt FROM appointments WHERE id = p_appointment FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'VEYRA_NOT_FOUND'; END IF;
  SELECT * INTO v_business FROM businesses WHERE id = v_appt.business_id;
  IF NOT (owns_business(v_business.id) OR is_admin()) THEN RAISE EXCEPTION 'VEYRA_NOT_FOUND'; END IF;
  v_when := to_char(v_appt.starts_at AT TIME ZONE 'Europe/Istanbul', 'DD.MM.YYYY HH24:MI');
  -- Paid and confirmed automatically, not yet answered by the business.
  v_auto := v_appt.status = 'confirmed' AND v_appt.approved_at IS NULL AND v_appt.starts_at > now();

  IF p_action = 'approve' THEN
    IF v_auto THEN
      -- Already confirmed for the customer: only record the business's decision.
      UPDATE appointments SET approved_at = now() WHERE id = v_appt.id;
      RETURN;
    END IF;
    IF v_appt.status <> 'pending_approval' THEN RAISE EXCEPTION 'VEYRA_INVALID_STATE'; END IF;
    -- F05: a request is answered before it starts; afterwards it expires automatically.
    IF v_appt.starts_at <= now() THEN RAISE EXCEPTION 'VEYRA_INVALID_STATE'; END IF;
    UPDATE appointments SET status = 'confirmed', approved_at = now() WHERE id = v_appt.id;
    PERFORM notify(v_appt.customer_id, 'appointment_confirmed', 'Randevunuz onaylandı',
      v_business.name || ' - ' || v_appt.service_name || ', ' || v_when, '/randevularim');
  ELSIF p_action = 'reject' THEN
    IF NOT (v_appt.status = 'pending_approval' OR v_auto) THEN RAISE EXCEPTION 'VEYRA_INVALID_STATE'; END IF;
    UPDATE appointments SET status = 'rejected', cancelled_by = 'business', cancelled_at = now(),
      cancellation_reason = v_reason
    WHERE id = v_appt.id;
    v_refund := open_refund(v_appt, 'İşletme randevuyu onaylamadı' || coalesce(': ' || v_reason, ''));
    PERFORM notify(v_appt.customer_id, 'appointment_cancelled', 'Randevu talebiniz reddedildi',
      v_business.name || ' ' || v_when || ' randevunuzu onaylayamadı.'
      || CASE WHEN v_refund THEN ' Kapora iadeniz işleme alındı.' ELSE '' END, '/randevularim');
  ELSIF p_action IN ('complete','no_show') THEN
    IF v_appt.status <> 'confirmed' THEN RAISE EXCEPTION 'VEYRA_INVALID_STATE'; END IF;
    IF v_appt.starts_at > now() THEN RAISE EXCEPTION 'VEYRA_TOO_EARLY'; END IF;
    IF p_action = 'complete' THEN
      IF v_appt.price_max IS NULL THEN
        -- Fixed price: as before. A final price, if one is sent, must be the listed price.
        IF p_price_note IS NOT NULL OR (p_final_price IS NOT NULL AND p_final_price <> v_appt.total_price) THEN
          RAISE EXCEPTION 'VEYRA_INVALID_INPUT';
        END IF;
        v_total := v_appt.total_price;
        UPDATE appointments SET status = 'completed' WHERE id = v_appt.id;
      ELSE
        -- Range: the business enters what it actually charged; it becomes the booking's total.
        v_note := private.check_final_price(v_appt, p_final_price, p_price_note);
        v_total := p_final_price;
        UPDATE appointments
        SET status = 'completed', total_price = v_total, remaining_amount = v_total - deposit_amount,
            final_price_at = now(), final_price_note = v_note
        WHERE id = v_appt.id;
        INSERT INTO final_price_changes (appointment_id, changed_by, source, old_total, new_total, new_note)
        VALUES (v_appt.id, v_uid, 'complete', v_appt.total_price, v_total, v_note);
      END IF;
      SELECT commission_rate INTO v_rate FROM platform_settings WHERE id = 1;
      INSERT INTO commission_records (appointment_id, business_id, total_amount, commission_rate, commission_amount)
      VALUES (v_appt.id, v_appt.business_id, v_total, v_rate, round(v_total * v_rate / 100, 2))
      ON CONFLICT (appointment_id) DO NOTHING;
      IF v_appt.price_max IS NOT NULL THEN
        PERFORM notify(v_appt.customer_id, 'final_price', 'Hizmet bedeli kesinleşti',
          v_business.name || ' - ' || v_appt.service_name || ', ' || v_when
          || ': kesinleşen hizmet bedeli ' || format_tl(v_total) || ' ₺ (fiyat aralığı '
          || format_tl(v_appt.price_min) || ' – ' || format_tl(v_appt.price_max) || ' ₺).'
          || CASE WHEN v_total > v_appt.price_max
               THEN ' Bedel fiyat aralığının üzerinde; işletmenin açıklamasını Randevularım sayfasında görebilirsiniz.'
               ELSE '' END
          || ' Tutara itirazınız varsa Yardım ve Destek sayfasından bize yazabilirsiniz.',
          '/randevularim?sekme=gecmis');
      END IF;
      PERFORM notify(v_appt.customer_id, 'review_request', 'Deneyiminizi değerlendirin',
        v_business.name || ' ziyaretiniz nasıldı? Yorumunuzu paylaşın.', '/randevularim?sekme=gecmis');
    ELSE
      UPDATE appointments SET status = 'no_show' WHERE id = v_appt.id;
    END IF;
  ELSE
    RAISE EXCEPTION 'VEYRA_INVALID_INPUT';
  END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public.business_update_appointment(
  p_appointment uuid, p_action text, p_reason text DEFAULT ''::text,
  p_final_price numeric DEFAULT NULL, p_price_note text DEFAULT NULL
)
RETURNS void
LANGUAGE sql
SET search_path TO ''
AS $function$ SELECT private.business_update_appointment(p_appointment, p_action, p_reason, p_final_price, p_price_note); $function$;

REVOKE ALL ON FUNCTION private.business_update_appointment(uuid, text, text, numeric, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.business_update_appointment(uuid, text, text, numeric, text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.business_update_appointment(uuid, text, text, numeric, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.business_update_appointment(uuid, text, text, numeric, text) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 6. Admin correction after an objection
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.admin_set_final_price(p_appointment uuid, p_final_price numeric, p_note text DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'private', 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_appt appointments%ROWTYPE;
  v_business businesses%ROWTYPE;
  v_note text;
  v_status text;
  v_has_record boolean;
  v_rate numeric(5,2);
  v_when text;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'VEYRA_AUTH_REQUIRED'; END IF;
  PERFORM private.assert_active_member();
  IF NOT is_admin() THEN RAISE EXCEPTION 'VEYRA_FORBIDDEN'; END IF;
  SELECT * INTO v_appt FROM appointments WHERE id = p_appointment FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'VEYRA_NOT_FOUND'; END IF;
  IF v_appt.status <> 'completed' OR v_appt.price_max IS NULL THEN RAISE EXCEPTION 'VEYRA_INVALID_STATE'; END IF;
  -- p_note NULL keeps the business's explanation the customer already saw; '' clears it.
  v_note := private.check_final_price(v_appt, p_final_price, coalesce(p_note, v_appt.final_price_note));
  -- Nothing to correct: no write, no notification.
  IF p_final_price = v_appt.total_price AND v_note IS NOT DISTINCT FROM v_appt.final_price_note THEN RETURN; END IF;

  -- An invoiced or paid commission is settled outside the platform: it is not rewritten here.
  SELECT status INTO v_status FROM commission_records WHERE appointment_id = v_appt.id FOR UPDATE;
  v_has_record := FOUND;
  IF v_has_record AND v_status <> 'pending' THEN RAISE EXCEPTION 'VEYRA_INVALID_STATE_COMMISSION'; END IF;

  UPDATE appointments
  SET total_price = p_final_price, remaining_amount = p_final_price - deposit_amount,
      final_price_at = coalesce(final_price_at, now()), final_price_note = v_note
  WHERE id = v_appt.id;
  INSERT INTO final_price_changes (appointment_id, changed_by, source, old_total, new_total, new_note)
  VALUES (v_appt.id, v_uid, 'admin', v_appt.total_price, p_final_price, v_note);

  IF v_has_record THEN
    UPDATE commission_records
    SET total_amount = p_final_price, commission_amount = round(p_final_price * commission_rate / 100, 2)
    WHERE appointment_id = v_appt.id;
  ELSE
    SELECT commission_rate INTO v_rate FROM platform_settings WHERE id = 1;
    INSERT INTO commission_records (appointment_id, business_id, total_amount, commission_rate, commission_amount)
    VALUES (v_appt.id, v_appt.business_id, p_final_price, v_rate, round(p_final_price * v_rate / 100, 2))
    ON CONFLICT (appointment_id) DO NOTHING;
  END IF;

  SELECT * INTO v_business FROM businesses WHERE id = v_appt.business_id;
  v_when := to_char(v_appt.starts_at AT TIME ZONE 'Europe/Istanbul', 'DD.MM.YYYY HH24:MI');
  PERFORM notify(v_appt.customer_id, 'final_price', 'Hizmet bedeli güncellendi',
    v_business.name || ' - ' || v_appt.service_name || ', ' || v_when
    || ': hizmet bedeli Rango ekibi tarafından ' || format_tl(p_final_price) || ' ₺ olarak güncellendi (fiyat aralığı '
    || format_tl(v_appt.price_min) || ' – ' || format_tl(v_appt.price_max) || ' ₺).',
    '/randevularim?sekme=gecmis');
  IF v_business.owner_id IS NOT NULL THEN
    PERFORM notify(v_business.owner_id, 'final_price', 'Hizmet bedeli güncellendi',
      v_appt.service_name || ', ' || v_when || ' randevusunun hizmet bedeli Rango ekibi tarafından '
      || format_tl(p_final_price) || ' ₺ olarak güncellendi. Komisyon yeni tutar üzerinden hesaplandı.',
      '/isletme/kazanc');
  END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_set_final_price(p_appointment uuid, p_final_price numeric, p_note text DEFAULT NULL)
RETURNS void
LANGUAGE sql
SET search_path TO ''
AS $function$ SELECT private.admin_set_final_price(p_appointment, p_final_price, p_note); $function$;

REVOKE ALL ON FUNCTION private.admin_set_final_price(uuid, numeric, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.admin_set_final_price(uuid, numeric, text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.admin_set_final_price(uuid, numeric, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_final_price(uuid, numeric, text) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
