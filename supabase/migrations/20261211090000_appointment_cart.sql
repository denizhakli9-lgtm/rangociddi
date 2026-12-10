/*
  # Sepet: tek randevuda birden fazla hizmet

  Müşteri bir işletmeden birden fazla hizmeti sepete ekleyip tek randevu olarak alır.
  Hizmetler aynı uzmanda art arda yapılır: süre ve fiyat toplanır, kampanya her hizmete
  ayrı uygulanır, kapora toplam tutar üzerinden hesaplanır.

  1. Tablo `appointment_services`: sepetle alınan randevunun hizmet satırları (2-6 satır).
     Tek hizmetli randevularda satır yoktur; o randevular bugünkü yoldan hiç ayrılmaz.
     Randevu satırı toplamları taşır: service_id = ilk hizmet, service_name = adlar " + " ile,
     süre / liste fiyatı / indirim / toplam = satırların toplamı, kampanya alanları = en çok
     indirim veren satırınki.
  2. `get_cart_slots(hizmetler, uzman, gün, hariç)`: toplam süreye göre boş saatler. Uzman,
     seçilen hizmetlerin hepsini veriyor olmalı. Tek hizmette get_available_slots ile aynı sonuç.
  3. `create_cart_appointment(hizmetler, uzman, saat, not, beklenen toplam)`: create_appointment
     ile aynı kurallar ve sınırlar. Tek hizmet gelirse doğrudan create_appointment çalışır.
  4. Satırlı randevularda: ödeme öncesi fiyat yenileme satır satır, erteleme toplam süreye göre,
     komisyonda Rango katkısı yalnızca Rango kampanyalı satırların indirimi, PayTR sipariş anlık
     görüntüsü satır indirimlerini de saklar ve ödeme gelince geri yükler.

  Eski uygulama sürümlerinin çağırdığı create_appointment ve get_available_slots değişmez.
*/

-- ---------------------------------------------------------------------------
-- 1. Hizmet satırları
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.appointment_services (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  appointment_id uuid NOT NULL REFERENCES public.appointments(id) ON DELETE CASCADE,
  sort_order smallint NOT NULL,
  service_id uuid REFERENCES public.services(id) ON DELETE SET NULL,
  service_name text NOT NULL,
  duration_minutes integer NOT NULL,
  list_price numeric(10,2) NOT NULL,
  discount_amount numeric(10,2) NOT NULL DEFAULT 0,
  campaign_id uuid REFERENCES public.campaigns(id) ON DELETE SET NULL,
  campaign_name text,
  campaign_funded_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT appointment_services_sort_order_check CHECK (sort_order BETWEEN 1 AND 6),
  CONSTRAINT appointment_services_duration_check CHECK (duration_minutes > 0),
  CONSTRAINT appointment_services_amounts_check CHECK (list_price >= 0 AND discount_amount >= 0 AND discount_amount <= list_price),
  CONSTRAINT appointment_services_funded_by_check CHECK (campaign_funded_by IS NULL OR campaign_funded_by IN ('business', 'platform')),
  CONSTRAINT appointment_services_order_key UNIQUE (appointment_id, sort_order)
);

CREATE INDEX IF NOT EXISTS appointment_services_service_idx ON public.appointment_services (service_id) WHERE service_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS appointment_services_campaign_idx ON public.appointment_services (campaign_id) WHERE campaign_id IS NOT NULL;

ALTER TABLE public.appointment_services ENABLE ROW LEVEL SECURITY;

-- Randevuyu gören (müşterisi, işletme sahibi, yönetici) satırlarını da görür: alt sorgu
-- appointments tablosunun kendi RLS kuralından geçer. Yazma yalnızca sunucu fonksiyonlarından.
DROP POLICY IF EXISTS appointment_services_select ON public.appointment_services;
CREATE POLICY appointment_services_select ON public.appointment_services
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.appointments a WHERE a.id = appointment_services.appointment_id));

REVOKE ALL ON public.appointment_services FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.appointment_services TO authenticated;
GRANT ALL ON public.appointment_services TO service_role;

-- ---------------------------------------------------------------------------
-- 2. Toplam süreye göre boş saatler
-- ---------------------------------------------------------------------------
-- get_available_slots ile aynı kurallar; fark: süre seçilen hizmetlerin toplamıdır ve uzman
-- hizmetlerin hepsini veriyor olmalıdır. Geçersiz liste (boş, 6'dan fazla, yinelenen, kapalı
-- ya da farklı işletmelerden hizmet) boş sonuç döndürür.
CREATE OR REPLACE FUNCTION private.get_cart_slots(p_services uuid[], p_employee uuid, p_date date, p_exclude uuid DEFAULT NULL)
RETURNS TABLE(slot_start timestamptz, slot_employee_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = private, public AS $$
DECLARE
  v_count int := coalesce(cardinality(p_services), 0);
  v_found int;
  v_businesses int;
  v_business uuid;
  v_duration int;
  v_settings platform_settings%ROWTYPE;
  v_wh working_hours%ROWTYPE;
  v_today date := (now() AT TIME ZONE 'Europe/Istanbul')::date;
  v_open int; v_close int; v_bs int; v_be int; v_t int;
  v_start timestamptz; v_end timestamptz;
  v_emp record;
BEGIN
  IF v_count < 1 OR v_count > 6 OR array_ndims(p_services) <> 1 OR array_position(p_services, NULL) IS NOT NULL THEN RETURN; END IF;

  SELECT count(*), count(DISTINCT s.business_id), (array_agg(s.business_id))[1], sum(s.duration_minutes)
  INTO v_found, v_businesses, v_business, v_duration
  FROM (SELECT DISTINCT u.id FROM unnest(p_services) u(id)) d
  JOIN services s ON s.id = d.id AND s.is_active
  JOIN businesses b ON b.id = s.business_id AND b.status = 'approved' AND b.owner_id IS NOT NULL;
  IF v_found <> v_count OR v_businesses <> 1 THEN RETURN; END IF;

  SELECT * INTO v_settings FROM platform_settings WHERE id = 1;
  IF p_date < v_today OR p_date > v_today + v_settings.max_booking_days THEN RETURN; END IF;

  SELECT * INTO v_wh FROM working_hours w WHERE w.business_id = v_business AND w.weekday = extract(isodow FROM p_date)::int;
  IF NOT FOUND OR v_wh.is_closed THEN RETURN; END IF;

  v_open := (extract(epoch FROM v_wh.open_time) / 60)::int;
  v_close := (extract(epoch FROM v_wh.close_time) / 60)::int;
  v_bs := CASE WHEN v_wh.break_start IS NULL OR v_wh.break_end IS NULL THEN NULL ELSE (extract(epoch FROM v_wh.break_start) / 60)::int END;
  v_be := CASE WHEN v_bs IS NULL THEN NULL ELSE (extract(epoch FROM v_wh.break_end) / 60)::int END;

  FOR v_emp IN
    SELECT e.id FROM employees e
    WHERE e.business_id = v_business AND e.is_active
      AND (p_employee IS NULL OR e.id = p_employee)
      AND NOT EXISTS (
        SELECT 1 FROM unnest(p_services) u(id)
        WHERE NOT EXISTS (SELECT 1 FROM employee_services es WHERE es.employee_id = e.id AND es.service_id = u.id)
      )
    ORDER BY e.sort_order, e.full_name
  LOOP
    v_t := v_open;
    WHILE v_t + v_duration <= v_close LOOP
      v_start := (p_date::timestamp + make_interval(mins => v_t)) AT TIME ZONE 'Europe/Istanbul';
      v_end := v_start + make_interval(mins => v_duration);
      IF v_start >= now() + make_interval(mins => v_settings.min_lead_minutes)
        AND (v_bs IS NULL OR NOT (v_t < v_be AND v_t + v_duration > v_bs))
        AND NOT EXISTS (
          SELECT 1 FROM appointments a
          WHERE a.employee_id = v_emp.id
            AND (p_exclude IS NULL OR a.id <> p_exclude)
            AND a.status IN ('pending_approval','confirmed','pending_payment')
            AND (a.status <> 'pending_payment' OR a.created_at > now() - make_interval(mins => v_settings.pending_payment_minutes))
            AND tstzrange(a.starts_at, a.ends_at, '[)') && tstzrange(v_start, v_end, '[)')
        )
        AND NOT EXISTS (
          SELECT 1 FROM time_slots ts
          WHERE ts.business_id = v_business
            AND (ts.employee_id IS NULL OR ts.employee_id = v_emp.id)
            AND tstzrange(ts.starts_at, ts.ends_at, '[)') && tstzrange(v_start, v_end, '[)')
        )
      THEN
        slot_start := v_start;
        slot_employee_id := v_emp.id;
        RETURN NEXT;
      END IF;
      v_t := v_t + v_settings.slot_interval_minutes;
    END LOOP;
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_cart_slots(p_services uuid[], p_employee uuid, p_date date, p_exclude uuid DEFAULT NULL)
RETURNS TABLE(slot_start timestamptz, slot_employee_id uuid)
LANGUAGE sql STABLE SET search_path = '' AS
$$ SELECT s.slot_start, s.slot_employee_id FROM private.get_cart_slots(p_services, p_employee, p_date, p_exclude) s; $$;

REVOKE EXECUTE ON FUNCTION private.get_cart_slots(uuid[], uuid, date, uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.get_cart_slots(uuid[], uuid, date, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.get_cart_slots(uuid[], uuid, date, uuid) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_cart_slots(uuid[], uuid, date, uuid) TO anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. Sepetle randevu
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.create_cart_appointment(p_services uuid[], p_employee uuid, p_starts_at timestamptz,
  p_note text DEFAULT '', p_expected_total numeric DEFAULT NULL)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = private, public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_count int := coalesce(cardinality(p_services), 0);
  v_settings platform_settings%ROWTYPE;
  v_business businesses%ROWTYPE;
  v_employee employees%ROWTYPE;
  v_lines jsonb;
  v_found int;
  v_businesses int;
  v_business_id uuid;
  v_name text;
  v_duration int;
  v_list numeric(10,2);
  v_discount numeric(10,2);
  v_total numeric(10,2);
  v_deposit numeric(10,2);
  v_head record;
  v_id uuid;
  v_status text;
  v_same_day boolean;
  v_holds int;
  v_active int;
  v_recent int;
  v_here int;
BEGIN
  -- One service: exactly the existing booking path.
  IF v_count = 1 AND array_ndims(p_services) = 1 THEN
    RETURN private.create_appointment(p_services[1], p_employee, p_starts_at, p_note, p_expected_total);
  END IF;

  IF v_uid IS NULL THEN RAISE EXCEPTION 'VEYRA_AUTH_REQUIRED'; END IF;
  PERFORM private.assert_active_member();
  IF NOT private.has_role('customer') THEN RAISE EXCEPTION 'VEYRA_CUSTOMER_ONLY'; END IF;
  IF p_starts_at IS NULL OR char_length(coalesce(p_note, '')) > 500
     OR v_count < 2 OR v_count > 6 OR array_ndims(p_services) <> 1 OR array_position(p_services, NULL) IS NOT NULL
     OR (SELECT count(DISTINCT u.id) FROM unnest(p_services) u(id)) <> v_count THEN
    RAISE EXCEPTION 'VEYRA_INVALID_INPUT';
  END IF;

  SELECT * INTO v_settings FROM platform_settings WHERE id = 1;

  -- Server-side price, read once: every line is its list price minus its own best campaign.
  SELECT jsonb_agg(jsonb_build_object(
      'sort_order', u.ord, 'service_id', s.id, 'business_id', s.business_id, 'service_name', s.name,
      'duration_minutes', s.duration_minutes, 'list_price', s.price,
      'discount_amount', coalesce(bc.discount_amount, 0), 'campaign_id', bc.campaign_id,
      'campaign_name', bc.campaign_name,
      'campaign_funded_by', CASE WHEN bc.campaign_id IS NOT NULL THEN bc.funded_by END) ORDER BY u.ord)
  INTO v_lines
  FROM unnest(p_services) WITH ORDINALITY u(id, ord)
  JOIN services s ON s.id = u.id AND s.is_active
  LEFT JOIN LATERAL private.best_campaign(s.id, s.price, now()) bc ON true;

  SELECT count(*), count(DISTINCT l.business_id), (array_agg(l.business_id))[1],
         string_agg(l.service_name, ' + ' ORDER BY l.sort_order), sum(l.duration_minutes), sum(l.list_price), sum(l.discount_amount)
  INTO v_found, v_businesses, v_business_id, v_name, v_duration, v_list, v_discount
  FROM jsonb_to_recordset(coalesce(v_lines, '[]'::jsonb))
    AS l(sort_order int, business_id uuid, service_name text, duration_minutes int, list_price numeric, discount_amount numeric);
  IF v_found <> v_count THEN RAISE EXCEPTION 'VEYRA_NOT_FOUND'; END IF;
  IF v_businesses <> 1 THEN RAISE EXCEPTION 'VEYRA_INVALID_INPUT'; END IF;

  SELECT * INTO v_business FROM businesses WHERE id = v_business_id AND status = 'approved';
  IF NOT FOUND THEN RAISE EXCEPTION 'VEYRA_NOT_FOUND'; END IF;
  -- Owner decision: demo businesses (no owner account) stay visible but take no bookings.
  IF v_business.owner_id IS NULL THEN RAISE EXCEPTION 'VEYRA_BOOKING_CLOSED'; END IF;
  SELECT * INTO v_employee FROM employees WHERE id = p_employee AND business_id = v_business.id AND is_active;
  IF NOT FOUND THEN RAISE EXCEPTION 'VEYRA_NOT_FOUND'; END IF;

  v_total := v_list - v_discount;
  -- The customer approved a different total (a campaign started, ended or changed meanwhile).
  IF p_expected_total IS NOT NULL AND round(p_expected_total, 2) <> v_total THEN
    RAISE EXCEPTION 'VEYRA_INVALID_STATE_PRICE_CHANGED';
  END IF;

  -- Same limits as a single-service booking: one attempt at a time per customer, bounded holds and bookings.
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
    SELECT 1 FROM private.get_cart_slots(p_services, p_employee, (p_starts_at AT TIME ZONE 'Europe/Istanbul')::date, NULL) g
    WHERE g.slot_start = p_starts_at AND g.slot_employee_id = p_employee
  ) THEN
    RAISE EXCEPTION 'VEYRA_SLOT_TAKEN';
  END IF;

  v_deposit := private.deposit_for(v_business.deposit_type, v_business.deposit_value, v_total);

  -- Same-day (Istanbul) bookings always wait for the owner's approval.
  v_same_day := (p_starts_at AT TIME ZONE 'Europe/Istanbul')::date = (now() AT TIME ZONE 'Europe/Istanbul')::date;
  v_status := CASE WHEN v_deposit > 0 THEN 'pending_payment'
                   WHEN v_business.auto_confirm AND NOT v_same_day THEN 'confirmed'
                   ELSE 'pending_approval' END;

  -- The booking row shows the campaign of the line with the largest discount (all NULL when there is none).
  SELECT h.campaign_id, h.campaign_name, h.campaign_funded_by INTO v_head
  FROM (SELECT 1) one
  LEFT JOIN LATERAL (
    SELECT l.campaign_id, l.campaign_name, l.campaign_funded_by
    FROM jsonb_to_recordset(v_lines)
      AS l(sort_order int, discount_amount numeric, campaign_id uuid, campaign_name text, campaign_funded_by text)
    WHERE l.campaign_id IS NOT NULL
    ORDER BY l.discount_amount DESC, l.sort_order LIMIT 1
  ) h ON true;

  BEGIN
    INSERT INTO appointments (customer_id, business_id, service_id, employee_id, starts_at, ends_at, status,
      service_name, employee_name, duration_minutes, total_price, deposit_amount, remaining_amount, customer_note,
      cancellation_hours, list_price, discount_amount, campaign_id, campaign_name, campaign_funded_by, service_fee)
    VALUES (v_uid, v_business.id, p_services[1], v_employee.id, p_starts_at,
      p_starts_at + make_interval(mins => v_duration), v_status,
      v_name, v_employee.full_name, v_duration, v_total, v_deposit,
      v_total - v_deposit, coalesce(p_note, ''), v_business.cancellation_hours,
      v_list, v_discount, v_head.campaign_id, v_head.campaign_name, v_head.campaign_funded_by, 0)
    RETURNING id INTO v_id;
  EXCEPTION WHEN exclusion_violation THEN
    RAISE EXCEPTION 'VEYRA_SLOT_TAKEN';
  END;

  INSERT INTO appointment_services (appointment_id, sort_order, service_id, service_name, duration_minutes,
    list_price, discount_amount, campaign_id, campaign_name, campaign_funded_by)
  SELECT v_id, l.sort_order, l.service_id, l.service_name, l.duration_minutes,
    l.list_price, l.discount_amount, l.campaign_id, l.campaign_name, l.campaign_funded_by
  FROM jsonb_to_recordset(v_lines)
    AS l(sort_order int, service_id uuid, service_name text, duration_minutes int, list_price numeric,
         discount_amount numeric, campaign_id uuid, campaign_name text, campaign_funded_by text);

  INSERT INTO payments (appointment_id, customer_id, business_id, amount, status, provider, paid_at)
  VALUES (v_id, v_uid, v_business.id, v_deposit,
    CASE WHEN v_deposit > 0 THEN 'pending' ELSE 'paid' END,
    v_settings.payment_provider,
    CASE WHEN v_deposit > 0 THEN NULL ELSE now() END);

  IF v_status <> 'pending_payment' THEN
    UPDATE businesses SET booking_count = booking_count + 1 WHERE id = v_business.id;
    PERFORM notify(v_uid, 'appointment_confirmed',
      CASE WHEN v_status = 'confirmed' THEN 'Randevunuz onaylandı' ELSE 'Randevu talebiniz alındı' END,
      v_business.name || ' - ' || v_name || ', ' || to_char(p_starts_at AT TIME ZONE 'Europe/Istanbul', 'DD.MM.YYYY HH24:MI')
      || CASE WHEN v_status = 'pending_approval' THEN '. Randevunuz işletme onayından sonra kesinleşir.' ELSE '' END,
      '/randevularim');
    PERFORM notify(v_business.owner_id, 'new_booking',
      CASE WHEN v_status = 'confirmed' THEN 'Yeni randevu' ELSE 'Onay bekleyen yeni randevu' END,
      v_name || ', ' || to_char(p_starts_at AT TIME ZONE 'Europe/Istanbul', 'DD.MM.YYYY HH24:MI'), '/isletme/randevular');
  END IF;

  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_cart_appointment(p_services uuid[], p_employee uuid, p_starts_at timestamptz,
  p_note text DEFAULT '', p_expected_total numeric DEFAULT NULL)
RETURNS uuid
LANGUAGE sql SET search_path = '' AS $$
  SELECT private.create_cart_appointment(p_services, p_employee, p_starts_at, p_note, p_expected_total);
$$;

REVOKE EXECUTE ON FUNCTION private.create_cart_appointment(uuid[], uuid, timestamptz, text, numeric) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.create_cart_appointment(uuid[], uuid, timestamptz, text, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.create_cart_appointment(uuid[], uuid, timestamptz, text, numeric) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_cart_appointment(uuid[], uuid, timestamptz, text, numeric) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4a. Ödeme öncesi fiyat yenileme: satırlı randevuda satır satır
-- ---------------------------------------------------------------------------
-- Tek hizmetli randevu için davranış aynıdır (satır yoksa eski yol).
CREATE OR REPLACE FUNCTION private.reprice_pending_appointment(p_appointment uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = private, public AS $$
DECLARE
  v_appt appointments%ROWTYPE;
  v_business businesses%ROWTYPE;
  v_best record;
  v_lines boolean := false;
  v_list numeric(10,2);
  v_discount numeric(10,2);
  v_total numeric(10,2);
  v_deposit numeric(10,2);
  v_changed boolean := false;
  v_status text;
BEGIN
  SELECT * INTO v_appt FROM appointments WHERE id = p_appointment FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'VEYRA_NOT_FOUND'; END IF;

  IF v_appt.status = 'pending_payment' THEN
    SELECT * INTO v_business FROM businesses WHERE id = v_appt.business_id;
    v_lines := EXISTS (SELECT 1 FROM appointment_services l WHERE l.appointment_id = v_appt.id);

    IF v_lines THEN
      -- Cart booking: every line is re-checked against its own best campaign, on the list price it
      -- was booked with. A line whose service was deleted keeps its amounts.
      UPDATE appointment_services l SET
        discount_amount = coalesce(x.discount_amount, 0),
        campaign_id = x.campaign_id,
        campaign_name = x.campaign_name,
        campaign_funded_by = CASE WHEN x.campaign_id IS NOT NULL THEN x.funded_by END
      FROM (
        SELECT l2.id, bc.campaign_id, bc.campaign_name, bc.funded_by, bc.discount_amount
        FROM appointment_services l2
        LEFT JOIN LATERAL private.best_campaign(l2.service_id, l2.list_price, now()) bc ON true
        WHERE l2.appointment_id = v_appt.id AND l2.service_id IS NOT NULL
      ) x
      WHERE l.id = x.id
        AND (l.discount_amount IS DISTINCT FROM coalesce(x.discount_amount, 0)
             OR l.campaign_id IS DISTINCT FROM x.campaign_id);

      SELECT sum(l.list_price), sum(l.discount_amount) INTO v_list, v_discount
      FROM appointment_services l WHERE l.appointment_id = v_appt.id;
      -- Always one row (all NULL when no line has a campaign), so v_best is assigned on every path.
      SELECT h.campaign_id, h.campaign_name, h.funded_by INTO v_best
      FROM (SELECT 1) one
      LEFT JOIN LATERAL (
        SELECT l.campaign_id, l.campaign_name, l.campaign_funded_by AS funded_by
        FROM appointment_services l
        WHERE l.appointment_id = v_appt.id AND l.campaign_id IS NOT NULL
        ORDER BY l.discount_amount DESC, l.sort_order LIMIT 1
      ) h ON true;
    ELSE
      v_list := coalesce(v_appt.list_price, v_appt.total_price + v_appt.discount_amount);
      -- Always one row (all NULL when nothing applies), so v_best is assigned on every path.
      SELECT bc.* INTO v_best FROM (SELECT 1) one
      LEFT JOIN LATERAL private.best_campaign(v_appt.service_id, v_list, now()) bc ON true;
      v_discount := coalesce(v_best.discount_amount, 0);
    END IF;
    v_total := v_list - v_discount;

    IF v_appt.service_id IS NULL AND NOT v_lines THEN
      NULL;  -- The service was deleted: keep the amounts the booking was made with.
    ELSIF v_total <> v_appt.total_price THEN
      v_changed := true;
      v_deposit := private.deposit_for(v_business.deposit_type, v_business.deposit_value, v_total);
      UPDATE appointments SET list_price = v_list, discount_amount = v_discount, total_price = v_total,
        deposit_amount = v_deposit, remaining_amount = v_total - v_deposit,
        campaign_id = v_best.campaign_id, campaign_name = v_best.campaign_name,
        campaign_funded_by = CASE WHEN v_best.campaign_id IS NOT NULL THEN v_best.funded_by END
      WHERE id = v_appt.id;
      -- The customer has to approve the new amounts again. An order already opened at the old amounts
      -- keeps its own copy of the consent (paytr_orders.price_snapshot -> 'consent'), restored if it is paid.
      DELETE FROM sale_consents WHERE appointment_id = v_appt.id;

      IF v_deposit > 0 THEN
        UPDATE payments SET amount = v_deposit
        WHERE appointment_id = v_appt.id AND status = 'pending' AND payment_type = 'deposit';
      ELSE
        -- Became free (e.g. a 100 % campaign): same path as a zero-deposit booking.
        v_status := CASE WHEN v_business.auto_confirm
                           AND (v_appt.starts_at AT TIME ZONE 'Europe/Istanbul')::date > (now() AT TIME ZONE 'Europe/Istanbul')::date
                         THEN 'confirmed' ELSE 'pending_approval' END;
        UPDATE payments SET amount = 0, status = 'paid', paid_at = now()
        WHERE appointment_id = v_appt.id AND status = 'pending' AND payment_type = 'deposit';
        UPDATE appointments SET status = v_status WHERE id = v_appt.id;
        UPDATE businesses SET booking_count = booking_count + 1 WHERE id = v_business.id;
        PERFORM notify(v_appt.customer_id, 'appointment_confirmed',
          CASE WHEN v_status = 'confirmed' THEN 'Randevunuz onaylandı' ELSE 'Randevu talebiniz alındı' END,
          v_business.name || ' - ' || v_appt.service_name || ', '
          || to_char(v_appt.starts_at AT TIME ZONE 'Europe/Istanbul', 'DD.MM.YYYY HH24:MI'), '/randevularim');
        PERFORM notify(v_business.owner_id, 'new_booking',
          CASE WHEN v_status = 'confirmed' THEN 'Yeni randevu' ELSE 'Onay bekleyen yeni randevu' END,
          v_appt.service_name || ', ' || to_char(v_appt.starts_at AT TIME ZONE 'Europe/Istanbul', 'DD.MM.YYYY HH24:MI'),
          '/isletme/randevular');
      END IF;
    ELSIF v_best.campaign_id IS DISTINCT FROM v_appt.campaign_id THEN
      -- Same amount from another campaign: keep the record accurate, nothing to approve.
      UPDATE appointments SET campaign_id = v_best.campaign_id, campaign_name = v_best.campaign_name,
        campaign_funded_by = CASE WHEN v_best.campaign_id IS NOT NULL THEN v_best.funded_by END,
        list_price = v_list, discount_amount = v_discount
      WHERE id = v_appt.id;
    END IF;
    SELECT * INTO v_appt FROM appointments WHERE id = p_appointment;
  END IF;

  RETURN jsonb_build_object(
    'changed', v_changed,
    'status', v_appt.status,
    'list_price', coalesce(v_appt.list_price, v_appt.total_price + v_appt.discount_amount),
    'discount_amount', v_appt.discount_amount,
    'service_fee', v_appt.service_fee,
    'total_price', v_appt.total_price,
    'deposit_amount', v_appt.deposit_amount,
    'remaining_amount', v_appt.remaining_amount,
    'campaign_name', v_appt.campaign_name);
END;
$$;
REVOKE EXECUTE ON FUNCTION private.reprice_pending_appointment(uuid) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4b. Erteleme: satırlı randevuda toplam süreye ve bütün hizmetlere göre
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.reschedule_appointment(p_appointment uuid, p_employee uuid, p_starts_at timestamptz)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = private, public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_appt appointments%ROWTYPE;
  v_business businesses%ROWTYPE;
  v_employee employees%ROWTYPE;
  v_max int;
  v_new_status text;
  v_services uuid[];
  v_free boolean;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'VEYRA_AUTH_REQUIRED'; END IF;
  PERFORM private.assert_active_member();
  IF p_starts_at IS NULL THEN RAISE EXCEPTION 'VEYRA_INVALID_INPUT'; END IF;
  SELECT * INTO v_appt FROM appointments WHERE id = p_appointment AND customer_id = v_uid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'VEYRA_NOT_FOUND'; END IF;
  -- Cart booking: every service of it has to exist still (the same rule as for a single service).
  SELECT array_agg(l.service_id ORDER BY l.sort_order) INTO v_services
  FROM appointment_services l WHERE l.appointment_id = v_appt.id;
  IF v_appt.status NOT IN ('pending_approval','confirmed') OR v_appt.service_id IS NULL
     OR array_position(v_services, NULL) IS NOT NULL THEN
    RAISE EXCEPTION 'VEYRA_INVALID_STATE';
  END IF;
  SELECT * INTO v_business FROM businesses WHERE id = v_appt.business_id;
  IF v_business.owner_id IS NULL THEN RAISE EXCEPTION 'VEYRA_BOOKING_CLOSED'; END IF;
  SELECT max_reschedules INTO v_max FROM platform_settings WHERE id = 1;
  IF v_appt.reschedule_count >= v_max THEN RAISE EXCEPTION 'VEYRA_RESCHEDULE_LIMIT'; END IF;
  IF v_appt.starts_at - now() < make_interval(hours => coalesce(v_appt.cancellation_hours, v_business.cancellation_hours)) THEN
    RAISE EXCEPTION 'VEYRA_POLICY_WINDOW';
  END IF;

  SELECT * INTO v_employee FROM employees WHERE id = p_employee AND business_id = v_business.id AND is_active;
  IF NOT FOUND THEN RAISE EXCEPTION 'VEYRA_NOT_FOUND'; END IF;

  PERFORM release_expired_holds(p_employee);
  IF v_services IS NULL THEN
    v_free := EXISTS (
      SELECT 1 FROM get_available_slots(v_appt.service_id, p_employee, (p_starts_at AT TIME ZONE 'Europe/Istanbul')::date, v_appt.id) g
      WHERE g.slot_start = p_starts_at AND g.slot_employee_id = p_employee);
  ELSE
    v_free := EXISTS (
      SELECT 1 FROM private.get_cart_slots(v_services, p_employee, (p_starts_at AT TIME ZONE 'Europe/Istanbul')::date, v_appt.id) g
      WHERE g.slot_start = p_starts_at AND g.slot_employee_id = p_employee);
  END IF;
  IF NOT v_free THEN
    RAISE EXCEPTION 'VEYRA_SLOT_TAKEN';
  END IF;

  -- BL-02: a booking moved to today (Istanbul) needs the owner's approval again.
  v_new_status := CASE WHEN (p_starts_at AT TIME ZONE 'Europe/Istanbul')::date = (now() AT TIME ZONE 'Europe/Istanbul')::date
                       THEN 'pending_approval' ELSE v_appt.status END;

  BEGIN
    UPDATE appointments SET starts_at = p_starts_at,
      ends_at = p_starts_at + make_interval(mins => v_appt.duration_minutes),
      employee_id = v_employee.id, employee_name = v_employee.full_name,
      status = v_new_status,
      reschedule_count = reschedule_count + 1, reminder_sent = false
    WHERE id = v_appt.id;
  EXCEPTION WHEN exclusion_violation THEN
    RAISE EXCEPTION 'VEYRA_SLOT_TAKEN';
  END;

  PERFORM notify(v_uid, 'appointment_rescheduled', 'Randevunuz güncellendi',
    v_business.name || ' - yeni tarih: ' || to_char(p_starts_at AT TIME ZONE 'Europe/Istanbul', 'DD.MM.YYYY HH24:MI')
    || CASE WHEN v_new_status = 'pending_approval' AND v_appt.status = 'confirmed'
            THEN '. Aynı gün randevuları işletme onayından sonra kesinleşir.' ELSE '' END,
    '/randevularim');
  PERFORM notify(v_business.owner_id, 'appointment_rescheduled',
    CASE WHEN v_new_status = 'pending_approval' THEN 'Ertelenen randevu onayınızı bekliyor' ELSE 'Randevu ertelendi' END,
    v_appt.service_name || ': ' || to_char(v_appt.starts_at AT TIME ZONE 'Europe/Istanbul', 'DD.MM HH24:MI') || ' → '
    || to_char(p_starts_at AT TIME ZONE 'Europe/Istanbul', 'DD.MM.YYYY HH24:MI'), '/isletme/randevular');
END;
$$;

-- ---------------------------------------------------------------------------
-- 4c. Komisyon: Rango katkısı yalnızca Rango kampanyalı satırların indirimi
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.commission_platform_campaign()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = private, public AS $$
DECLARE
  v_appt appointments%ROWTYPE;
  v_lines int;
  v_share numeric(10,2);
BEGIN
  SELECT * INTO v_appt FROM appointments WHERE id = NEW.appointment_id;
  SELECT count(*), coalesce(sum(l.discount_amount) FILTER (WHERE l.campaign_funded_by = 'platform'), 0)
  INTO v_lines, v_share
  FROM appointment_services l WHERE l.appointment_id = NEW.appointment_id;
  IF v_lines = 0 THEN
    v_share := CASE WHEN v_appt.campaign_funded_by = 'platform' THEN coalesce(v_appt.discount_amount, 0) ELSE 0 END;
  END IF;
  IF v_share > 0 THEN
    NEW.total_amount := v_appt.total_price + v_share;
    NEW.commission_amount := round(NEW.total_amount * NEW.commission_rate / 100, 2);
    NEW.platform_discount_amount := v_share;
    NEW.platform_discount_status := 'pending';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION private.commission_platform_campaign() FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4d. PayTR sipariş anlık görüntüsü: satır indirimleri de saklanır ve geri yüklenir
-- ---------------------------------------------------------------------------
-- paytr_begin_order siparişi yazarken tetikleyici satırları anlık görüntüye ekler; böylece
-- ödeme fonksiyonunun kendisi değişmez.
CREATE OR REPLACE FUNCTION private.paytr_order_snapshot_lines()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = private, public AS $$
DECLARE
  v_lines jsonb;
BEGIN
  IF NEW.price_snapshot IS NULL THEN RETURN NEW; END IF;
  SELECT jsonb_agg(jsonb_build_object('id', l.id, 'discount_amount', l.discount_amount, 'campaign_id', l.campaign_id,
    'campaign_name', l.campaign_name, 'campaign_funded_by', l.campaign_funded_by) ORDER BY l.sort_order)
  INTO v_lines
  FROM appointment_services l WHERE l.appointment_id = NEW.appointment_id;
  IF v_lines IS NOT NULL THEN
    NEW.price_snapshot := NEW.price_snapshot || jsonb_build_object('lines', v_lines);
  END IF;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION private.paytr_order_snapshot_lines() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS paytr_orders_snapshot_lines ON private.paytr_orders;
CREATE TRIGGER paytr_orders_snapshot_lines BEFORE INSERT ON private.paytr_orders
  FOR EACH ROW EXECUTE FUNCTION private.paytr_order_snapshot_lines();

CREATE OR REPLACE FUNCTION private.apply_order_price_snapshot(p_oid text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = private, public AS $$
DECLARE
  v_order paytr_orders%ROWTYPE;
  s jsonb;
BEGIN
  SELECT * INTO v_order FROM paytr_orders WHERE merchant_oid = p_oid;
  s := v_order.price_snapshot;
  IF s IS NULL THEN RETURN; END IF;
  UPDATE appointments SET
    list_price = (s ->> 'list_price')::numeric,
    discount_amount = coalesce((s ->> 'discount_amount')::numeric, 0),
    total_price = (s ->> 'total_price')::numeric,
    deposit_amount = (s ->> 'deposit_amount')::numeric,
    remaining_amount = (s ->> 'remaining_amount')::numeric,
    campaign_id = CASE WHEN EXISTS (SELECT 1 FROM campaigns c WHERE c.id = (s ->> 'campaign_id')::uuid)
                       THEN (s ->> 'campaign_id')::uuid END,
    campaign_name = s ->> 'campaign_name',
    campaign_funded_by = s ->> 'campaign_funded_by',
    service_fee = coalesce((s ->> 'service_fee')::numeric, 0)
  WHERE id = v_order.appointment_id
    AND (total_price IS DISTINCT FROM (s ->> 'total_price')::numeric
         OR deposit_amount IS DISTINCT FROM (s ->> 'deposit_amount')::numeric
         OR campaign_id IS DISTINCT FROM (s ->> 'campaign_id')::uuid);
  -- Cart booking: the line discounts that go with the paid amounts.
  IF jsonb_typeof(s -> 'lines') = 'array' THEN
    UPDATE appointment_services l SET
      discount_amount = coalesce((x.v ->> 'discount_amount')::numeric, 0),
      campaign_id = CASE WHEN EXISTS (SELECT 1 FROM campaigns c WHERE c.id = (x.v ->> 'campaign_id')::uuid)
                         THEN (x.v ->> 'campaign_id')::uuid END,
      campaign_name = x.v ->> 'campaign_name',
      campaign_funded_by = x.v ->> 'campaign_funded_by'
    FROM jsonb_array_elements(s -> 'lines') x(v)
    WHERE l.id = (x.v ->> 'id')::uuid AND l.appointment_id = v_order.appointment_id;
  END IF;
  UPDATE payments SET amount = round(v_order.amount_kurus / 100.0, 2)
  WHERE id = v_order.payment_id AND amount <> round(v_order.amount_kurus / 100.0, 2);
  -- The consent that goes with the paid amounts (PayTR evidence) wins over any later one.
  IF jsonb_typeof(s -> 'consent') = 'object' THEN
    INSERT INTO sale_consents SELECT (jsonb_populate_record(NULL::sale_consents, s -> 'consent')).*
    ON CONFLICT (appointment_id) DO UPDATE SET
      customer_id = EXCLUDED.customer_id, business_id = EXCLUDED.business_id,
      sale_terms_version = EXCLUDED.sale_terms_version, consent_locale = EXCLUDED.consent_locale,
      payment_provider = EXCLUDED.payment_provider, payment_mode = EXCLUDED.payment_mode,
      business_name = EXCLUDED.business_name, business_address = EXCLUDED.business_address,
      service_name = EXCLUDED.service_name, employee_name = EXCLUDED.employee_name,
      starts_at = EXCLUDED.starts_at, duration_minutes = EXCLUDED.duration_minutes,
      total_price = EXCLUDED.total_price, deposit_amount = EXCLUDED.deposit_amount,
      pay_at_business = EXCLUDED.pay_at_business, cancellation_hours = EXCLUDED.cancellation_hours,
      accepted_at = EXCLUDED.accepted_at;
  END IF;
END;
$$;
REVOKE EXECUTE ON FUNCTION private.apply_order_price_snapshot(text) FROM PUBLIC, anon, authenticated;
