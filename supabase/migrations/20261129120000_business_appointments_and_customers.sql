/*
  # Business panel (1/2): appointments entered by the business, customer cards

  1. `appointments.source` ('rango' | 'business' | 'unknown') belongs to the appointment and never changes.
     Business-entered appointments (phone, WhatsApp, walk-in) have `customer_id` NULL and no payments row,
     so no Rango customer ever sees them, nothing is refunded or notified, and no commission is billed.
     Existing rows: 'rango' when the booking flow's deposit row exists (both historic create_appointment
     versions inserted it in the same transaction), otherwise 'unknown' ("Kaynak belirtilmemiş").
  2. `business_customers`: one card per Rango customer per business (linked by a trigger on every booking)
     plus cards the business enters itself. Owner-only (no admin branch). A Rango customer's name, phone and
     e-mail are shown only under the existing rule of business_customer_contacts (real booking at this business
     in the last 24 months); business-entered name/phone are the business's own data and are erased with the
     customer's or the owner's account (trigger on profiles.deleted_at) or by the owner (business_erase_customer).
  3. Availability for business-entered times: private.business_slot_problem (hours, break, blocks, overlap,
     minute arithmetic in Istanbul time, up to 30 days back). get_available_slots also treats a completed
     appointment that has not ended yet as busy (an early "Tamamlandı" must not free the rest of the slot).
  4. Owner RPCs: business_create_appointment, business_reschedule_appointment, business_free_slots,
     business_save_customer, business_move_customer_appointments (a card the business entered itself is moved onto
     another card of the same person, e.g. the Rango card created later; never automatic). Every write takes a
     mandatory request key (private.request_keys, params hash): a retry or double tap returns the first result;
     the same key with other parameters is refused. Keys older than 30 days are dropped lazily per business.
  5. Verbatim redefinitions with one stated change each: business_update_appointment (no commission for
     business-source rows), admin_stats, field_agent_businesses and account_open_obligations (business-source
     rows are not Rango bookings).
  6. appointments_busy_gist: partial GiST index whose predicate the overlap checks of get_available_slots and
     business_slot_problem imply (the busy rows of one employee in a time range).
  One transaction. appointments and payments are locked first (the order live booking transactions use), so a
  booking during the apply waits instead of deadlocking; a lock_timeout error means "apply again".
  The ledger, transfers and the money-dependent readers (customer list/detail, appointment extras, erase)
  follow in 20261129120100_business_ledger_and_payouts.sql.
*/

BEGIN;

SET lock_timeout = '5s';
LOCK TABLE public.appointments, public.payments IN ACCESS EXCLUSIVE MODE;

-- ===========================================================================
-- 1. Helpers
-- ===========================================================================

-- Istanbul calendar date of an instant (Turkey: UTC+3 all year; the zone name keeps history correct).
CREATE OR REPLACE FUNCTION private.ist_date(p_ts timestamptz)
RETURNS date
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$ SELECT (p_ts AT TIME ZONE 'Europe/Istanbul')::date $$;

-- Digits used to match phone numbers: "0532 111 22 33", "+90 532 111 2233" and "5321112233" give the same key.
-- Mirrored exactly by phoneKey() in src/pages/owner/ledgerApi.ts.
CREATE OR REPLACE FUNCTION private.phone_key(p_phone text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE WHEN length(k.d) < 7 THEN NULL ELSE k.d END
  FROM (
    SELECT CASE WHEN r.d LIKE '0090%' THEN substr(r.d, 5)
                WHEN length(r.d) = 12 AND r.d LIKE '90%' THEN substr(r.d, 3)
                WHEN length(r.d) = 11 AND r.d LIKE '0%' THEN substr(r.d, 2)
                ELSE r.d END AS d
    FROM (SELECT regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g') AS d) r
  ) k
$$;

REVOKE EXECUTE ON FUNCTION private.ist_date(timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION private.phone_key(text) FROM PUBLIC, anon, authenticated;

-- Salon collections are recorded from this moment on. Earlier visits without a collection are "Kayıt yok"
-- (not_tracked), never "Ödeme bekliyor".
-- Rango -> business transfers are recorded from deposits_tracked_since on (the same moment). A real deposit paid
-- earlier may have been settled outside the system: it is 'legacy' (an admin reconciles it), never "pending".
CREATE TABLE IF NOT EXISTS private.ledger_settings (
  id int PRIMARY KEY CHECK (id = 1),
  tracking_since timestamptz NOT NULL DEFAULT now(),
  deposits_tracked_since timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE private.ledger_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.ledger_settings FROM PUBLIC, anon, authenticated;
INSERT INTO private.ledger_settings (id, tracking_since, deposits_tracked_since) VALUES (1, now(), now())
ON CONFLICT (id) DO NOTHING;

-- Exactly-once writes: one row per (scope = business, request key). Kept with the hash of the normalised
-- parameters, so the same key with other parameters is refused instead of returning an unrelated result.
CREATE TABLE IF NOT EXISTS private.request_keys (
  scope uuid NOT NULL,
  key uuid NOT NULL,
  kind text NOT NULL,
  params_hash text NOT NULL,
  result_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (scope, key)
);
ALTER TABLE private.request_keys ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.request_keys FROM PUBLIC, anon, authenticated;
CREATE INDEX IF NOT EXISTS request_keys_scope_created_idx ON private.request_keys (scope, created_at);

-- Called only after the caller's right to p_scope was verified. Returns the earlier result, NULL for a new key.
-- The advisory lock serialises concurrent requests with the same key until the first one commits.
-- Keys only have to cover retries (minutes): this scope's keys older than 30 days are deleted here, a bounded
-- batch per call, skipping rows another request is deleting (no waits, no deadlocks).
CREATE OR REPLACE FUNCTION private.claim_request_key(p_scope uuid, p_key uuid, p_kind text, p_params_hash text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = private, public
AS $$
DECLARE
  v_row private.request_keys%ROWTYPE;
BEGIN
  IF p_scope IS NULL OR p_key IS NULL OR p_kind IS NULL OR p_params_hash IS NULL THEN RAISE EXCEPTION 'VEYRA_INVALID_INPUT'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('rango-req:' || p_scope::text || ':' || p_key::text, 0));
  DELETE FROM private.request_keys r
  WHERE r.scope = p_scope AND r.key IN (
    SELECT o.key FROM private.request_keys o
    WHERE o.scope = p_scope AND o.created_at < now() - interval '30 days'
    ORDER BY o.created_at
    LIMIT 200
    FOR UPDATE SKIP LOCKED);
  SELECT * INTO v_row FROM private.request_keys r WHERE r.scope = p_scope AND r.key = p_key;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF v_row.kind = p_kind AND v_row.params_hash = p_params_hash THEN RETURN v_row.result_id; END IF;
  RAISE EXCEPTION 'VEYRA_INVALID_INPUT';
END;
$$;

-- Plain insert after the work, outside any exception block: an error rolls the key back with the work.
CREATE OR REPLACE FUNCTION private.store_request_key(p_scope uuid, p_key uuid, p_kind text, p_params_hash text, p_result uuid)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = private, public
AS $$
  INSERT INTO private.request_keys (scope, key, kind, params_hash, result_id) VALUES (p_scope, p_key, p_kind, p_params_hash, p_result);
$$;

REVOKE EXECUTE ON FUNCTION private.claim_request_key(uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION private.store_request_key(uuid, uuid, text, text, uuid) FROM PUBLIC, anon, authenticated;

-- ===========================================================================
-- 2. Customer cards
-- ===========================================================================
CREATE TABLE IF NOT EXISTS public.business_customers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  -- Rango link, set only by the booking trigger / backfill. NO ACTION: profiles are anonymised, never deleted.
  profile_id uuid NULL REFERENCES public.profiles(id),
  -- Business-entered data (a Rango card may carry it too; shown only while the profile is not visible).
  full_name text NULL CHECK (full_name IS NULL OR char_length(btrim(full_name)) BETWEEN 2 AND 120),
  phone text NULL CHECK (phone IS NULL OR char_length(phone) <= 30),
  phone_key text NULL,
  note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 500),
  erased_at timestamptz NULL,
  created_by uuid NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT business_customers_identity CHECK (profile_id IS NOT NULL OR full_name IS NOT NULL),
  CONSTRAINT business_customers_profile_key UNIQUE (business_id, profile_id),
  CONSTRAINT business_customers_id_business_key UNIQUE (id, business_id)
);
CREATE INDEX IF NOT EXISTS business_customers_phone_key_idx ON public.business_customers (business_id, phone_key);
CREATE INDEX IF NOT EXISTS business_customers_profile_idx ON public.business_customers (profile_id);
CREATE INDEX IF NOT EXISTS business_customers_created_idx ON public.business_customers (business_id, created_at DESC);

ALTER TABLE public.business_customers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.business_customers FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.business_customers TO authenticated;
GRANT ALL ON public.business_customers TO service_role;

DROP POLICY IF EXISTS "business_customers_select_owner" ON public.business_customers;
CREATE POLICY "business_customers_select_owner" ON public.business_customers FOR SELECT TO authenticated
  USING (
    ((SELECT auth.jwt()) ->> 'is_anonymous')::boolean IS NOT TRUE
    AND (SELECT private.is_active_member())
    AND private.owns_business(business_id)
  );

-- ===========================================================================
-- 3. Appointments: source + card link (one ALTER, then one backfill UPDATE)
-- ===========================================================================
ALTER TABLE public.appointments
  ALTER COLUMN customer_id DROP NOT NULL,
  ALTER COLUMN customer_id DROP DEFAULT,
  ADD COLUMN source text NOT NULL DEFAULT 'rango'
    CONSTRAINT appointments_source_check CHECK (source IN ('rango', 'business', 'unknown')),
  ADD COLUMN business_customer_id uuid NULL,
  ADD CONSTRAINT appointments_id_business_key UNIQUE (id, business_id),
  ADD CONSTRAINT appointments_business_customer_fkey FOREIGN KEY (business_customer_id, business_id)
    REFERENCES public.business_customers (id, business_id) ON DELETE SET NULL (business_customer_id),
  ADD CONSTRAINT appointments_source_customer_check CHECK ((source = 'business') = (customer_id IS NULL));
CREATE INDEX IF NOT EXISTS appointments_business_customer_idx ON public.appointments (business_customer_id);
-- Busy rows of an employee in a time range. Both overlap checks (get_available_slots: a completed appointment that
-- has not ended counts; business_slot_problem: completed and live holds count) imply this predicate, so their
-- cached generic plans use it instead of scanning the employee's whole history (no_double_booking leaves out
-- 'completed').
CREATE INDEX IF NOT EXISTS appointments_busy_gist ON public.appointments
  USING gist (employee_id, tstzrange(starts_at, ends_at, '[)'))
  WHERE status IN ('pending_payment', 'pending_approval', 'confirmed', 'completed');

-- Target of the payout items' composite foreign key (migration 20261129120100).
ALTER TABLE public.payments ADD CONSTRAINT payments_id_business_key UNIQUE (id, business_id);

-- Backfill 1: a card for every customer who ever booked at a business.
INSERT INTO public.business_customers (business_id, profile_id)
SELECT DISTINCT a.business_id, a.customer_id FROM public.appointments a WHERE a.customer_id IS NOT NULL
ON CONFLICT ON CONSTRAINT business_customers_profile_key DO NOTHING;

-- Backfill 2: card link and source in one pass (triggers stay enabled; nothing reads appointments.updated_at).
UPDATE public.appointments a SET
  business_customer_id = c.id,
  source = CASE WHEN EXISTS (SELECT 1 FROM public.payments p
                             WHERE p.appointment_id = a.id AND p.payment_type = 'deposit' AND p.customer_id = a.customer_id)
                THEN 'rango' ELSE 'unknown' END
FROM public.business_customers c
WHERE c.business_id = a.business_id AND c.profile_id = a.customer_id;

-- Triggers (created after the backfill) -------------------------------------------------------------------

-- The source of an appointment never changes.
CREATE OR REPLACE FUNCTION private.guard_appointment_source()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = private, public
AS $$
BEGIN
  IF NEW.source IS DISTINCT FROM OLD.source THEN RAISE EXCEPTION 'VEYRA_INVALID_STATE'; END IF;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION private.guard_appointment_source() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS appointments_source_immutable ON public.appointments;
CREATE TRIGGER appointments_source_immutable
  BEFORE UPDATE OF source ON public.appointments
  FOR EACH ROW EXECUTE FUNCTION private.guard_appointment_source();

-- Every Rango booking lands on the customer's card at that business (created on first booking).
-- ON CONFLICT names the real constraint; RETURNING is empty on conflict, so the id is re-selected.
CREATE OR REPLACE FUNCTION private.link_appointment_customer_card()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = private, public
AS $$
DECLARE
  v_card uuid;
BEGIN
  IF NEW.customer_id IS NOT NULL THEN
    INSERT INTO business_customers (business_id, profile_id) VALUES (NEW.business_id, NEW.customer_id)
    ON CONFLICT ON CONSTRAINT business_customers_profile_key DO NOTHING;
    SELECT c.id INTO v_card FROM business_customers c WHERE c.business_id = NEW.business_id AND c.profile_id = NEW.customer_id;
    IF NEW.business_customer_id IS NOT NULL AND NEW.business_customer_id IS DISTINCT FROM v_card THEN
      RAISE EXCEPTION 'VEYRA_INVALID_INPUT';
    END IF;
    NEW.business_customer_id := v_card;
  END IF;
  -- customer_id NULL with a card: the composite foreign key guarantees the card is of the same business.
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION private.link_appointment_customer_card() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS appointments_link_customer_card ON public.appointments;
CREATE TRIGGER appointments_link_customer_card
  BEFORE INSERT OR UPDATE OF customer_id, business_customer_id ON public.appointments
  FOR EACH ROW EXECUTE FUNCTION private.link_appointment_customer_card();

-- No chat on appointments without a Rango customer (send_appointment_message would store a message nobody reads).
CREATE OR REPLACE FUNCTION private.guard_message_needs_customer()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = private, public
AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM appointments a WHERE a.id = NEW.appointment_id AND a.customer_id IS NULL) THEN
    RAISE EXCEPTION 'VEYRA_NOT_FOUND';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION private.guard_message_needs_customer() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS appointment_messages_require_customer ON public.appointment_messages;
CREATE TRIGGER appointment_messages_require_customer
  BEFORE INSERT ON public.appointment_messages
  FOR EACH ROW EXECUTE FUNCTION private.guard_message_needs_customer();

-- Account erasure: (a) what businesses wrote about the erased person (their card at every business and the
-- salon's texts on the appointments it entered on that card); (b) an erased business owner's cards, the salon's
-- texts on its own appointments and its request keys (they hash names, phones and notes).
-- Redefined by 20261129120100 to also blank the ledger and transfer texts.
CREATE OR REPLACE FUNCTION private.erase_business_customer_data()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = private, public
AS $$
BEGIN
  UPDATE business_customers SET full_name = NULL, phone = NULL, phone_key = NULL, note = '', updated_at = now()
  WHERE profile_id = NEW.id;
  UPDATE appointments a SET customer_note = '', cancellation_reason = NULL
  FROM business_customers c
  WHERE c.profile_id = NEW.id AND a.business_customer_id = c.id AND a.business_id = c.business_id
    AND a.source = 'business' AND (a.customer_note <> '' OR a.cancellation_reason IS NOT NULL);

  UPDATE business_customers c SET
    full_name = CASE WHEN c.profile_id IS NULL THEN 'Silinmiş müşteri' ELSE NULL END,
    phone = NULL, phone_key = NULL, note = '',
    erased_at = coalesce(c.erased_at, now()), updated_at = now()
  WHERE c.business_id IN (SELECT b.id FROM businesses b WHERE b.owner_id = NEW.id);
  UPDATE appointments a SET customer_note = '', cancellation_reason = NULL
  WHERE a.business_id IN (SELECT b.id FROM businesses b WHERE b.owner_id = NEW.id)
    AND a.source = 'business' AND (a.customer_note <> '' OR a.cancellation_reason IS NOT NULL);
  DELETE FROM request_keys k WHERE k.scope IN (SELECT b.id FROM businesses b WHERE b.owner_id = NEW.id);
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION private.erase_business_customer_data() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS profiles_erase_business_customer_data ON public.profiles;
CREATE TRIGGER profiles_erase_business_customer_data
  AFTER UPDATE OF deleted_at ON public.profiles
  FOR EACH ROW
  WHEN (OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL)
  EXECUTE FUNCTION private.erase_business_customer_data();

-- ===========================================================================
-- 4. Visibility (KVKK): one rule for every owner-facing output
-- ===========================================================================

-- Same rule as business_customer_contacts (20261114200000): a real booking of this person at this business
-- that starts in the last 24 months. Business-source rows (customer_id NULL) never count.
CREATE OR REPLACE FUNCTION private.business_sees_customer(p_business uuid, p_profile uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = private, public
AS $$
  SELECT p_profile IS NOT NULL AND EXISTS (
    SELECT 1 FROM appointments a
    WHERE a.business_id = p_business
      AND a.customer_id = p_profile
      AND a.starts_at >= now() - interval '24 months'
      AND (a.status IN ('pending_approval', 'confirmed', 'completed', 'no_show')
           OR (a.status = 'cancelled' AND a.cancelled_at >= a.starts_at))
  );
$$;

-- What the business may show for a card. Visible Rango profile: the profile's name/phone/e-mail (owner-entered
-- fields ignored). Hidden profile: only what the business entered itself. listable: the card may appear in lists
-- and be used in owner RPCs.
CREATE OR REPLACE FUNCTION private.business_customer_display(p_card uuid)
RETURNS TABLE (name text, phone text, email text, phone_key text, is_rango boolean, profile_visible boolean, listable boolean)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = private, public
AS $$
DECLARE
  v_c business_customers%ROWTYPE;
  v_p profiles%ROWTYPE;
  v_vis boolean := false;
BEGIN
  SELECT * INTO v_c FROM business_customers c WHERE c.id = p_card;
  IF NOT FOUND THEN RETURN; END IF;
  IF v_c.profile_id IS NOT NULL THEN
    v_vis := private.business_sees_customer(v_c.business_id, v_c.profile_id);
    IF v_vis THEN SELECT * INTO v_p FROM profiles p WHERE p.id = v_c.profile_id; END IF;
  END IF;

  IF v_vis THEN
    name := coalesce(nullif(btrim(v_p.full_name), ''), 'Rango müşterisi');
    phone := v_p.phone;
    email := v_p.email;
    phone_key := private.phone_key(v_p.phone);
  ELSE
    name := CASE WHEN v_c.profile_id IS NULL AND v_c.erased_at IS NOT NULL THEN 'Silinmiş müşteri'
                 WHEN v_c.full_name IS NOT NULL THEN v_c.full_name
                 WHEN v_c.profile_id IS NOT NULL THEN 'Rango müşterisi'
                 ELSE 'Müşteri' END;
    phone := v_c.phone;
    email := NULL;
    phone_key := v_c.phone_key;
  END IF;
  is_rango := v_c.profile_id IS NOT NULL;
  profile_visible := v_vis;
  listable := v_c.profile_id IS NULL OR v_vis OR v_c.full_name IS NOT NULL
    OR EXISTS (SELECT 1 FROM appointments a
               WHERE a.business_customer_id = v_c.id AND a.business_id = v_c.business_id
                 AND a.source = 'business' AND a.starts_at >= now() - interval '24 months');
  RETURN NEXT;
END;
$$;

-- Listable cards of a business whose shown phone has this key (duplicate warnings; never merges).
CREATE OR REPLACE FUNCTION private.business_cards_with_phone(p_business uuid, p_key text)
RETURNS SETOF uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = private, public
AS $$
DECLARE
  v_id uuid;
BEGIN
  IF p_key IS NULL THEN RETURN; END IF;
  FOR v_id IN
    SELECT c.id FROM business_customers c
    LEFT JOIN profiles p ON p.id = c.profile_id
    WHERE c.business_id = p_business
      AND (c.phone_key = p_key OR (c.profile_id IS NOT NULL AND private.phone_key(p.phone) = p_key))
    ORDER BY c.created_at, c.id
  LOOP
    IF EXISTS (SELECT 1 FROM private.business_customer_display(v_id) d WHERE d.listable AND d.phone_key = p_key) THEN
      RETURN NEXT v_id;
    END IF;
  END LOOP;
END;
$$;

-- Name, phone and e-mail shown for an appointment. Rango (or unknown) rows: the per-customer rule exactly as the
-- owner panel used it before (business_customer_contacts), otherwise 'Müşteri'. Business rows: the card.
CREATE OR REPLACE FUNCTION private.appointment_customer(p_appt uuid)
RETURNS TABLE (name text, phone text, email text, is_rango boolean, card_id uuid)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = private, public
AS $$
DECLARE
  v_customer uuid;
  v_business uuid;
  v_p profiles%ROWTYPE;
  v_d record;
BEGIN
  SELECT a.customer_id, a.business_id, a.business_customer_id INTO v_customer, v_business, card_id
  FROM appointments a WHERE a.id = p_appt;
  IF NOT FOUND THEN RETURN; END IF;
  IF v_customer IS NOT NULL THEN
    is_rango := true;
    IF private.business_sees_customer(v_business, v_customer) THEN
      SELECT * INTO v_p FROM profiles p WHERE p.id = v_customer;
      name := coalesce(nullif(btrim(v_p.full_name), ''), 'Müşteri');
      phone := v_p.phone;
      email := v_p.email;
    ELSE
      name := 'Müşteri';
    END IF;
  ELSE
    SELECT * INTO v_d FROM private.business_customer_display(card_id);
    name := coalesce(v_d.name, 'Müşteri');
    phone := v_d.phone;
    email := v_d.email;
    is_rango := coalesce(v_d.is_rango, false);
  END IF;
  RETURN NEXT;
END;
$$;

REVOKE EXECUTE ON FUNCTION private.business_sees_customer(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION private.business_customer_display(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION private.business_cards_with_phone(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION private.appointment_customer(uuid) FROM PUBLIC, anon, authenticated;

-- ===========================================================================
-- 5. Availability
-- ===========================================================================

-- Why a business-entered time is not possible (NULL = possible). Minute arithmetic in Istanbul wall time:
-- the end is start minutes + duration (no ::time wrap at midnight), the weekday comes from the Istanbul date.
-- Owners get no slot grid and no minimum lead time (walk-ins "now"); the platform horizon still applies.
CREATE OR REPLACE FUNCTION private.business_slot_problem(p_business uuid, p_employee uuid, p_duration int, p_starts_at timestamptz,
  p_exclude uuid DEFAULT NULL, p_allow_past boolean DEFAULT false)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = private, public
AS $$
DECLARE
  v_settings platform_settings%ROWTYPE;
  v_local timestamp;
  v_d date;
  v_today date := private.ist_date(now());
  v_t int;
  v_e int;
  v_wh working_hours%ROWTYPE;
  v_open int; v_close int; v_bs int; v_be int;
  v_end timestamptz;
BEGIN
  IF p_business IS NULL OR p_employee IS NULL OR p_starts_at IS NULL OR p_duration IS NULL OR p_duration <= 0
     OR date_trunc('minute', p_starts_at) <> p_starts_at THEN
    RETURN 'VEYRA_INVALID_INPUT';
  END IF;
  SELECT * INTO v_settings FROM platform_settings WHERE id = 1;
  v_local := p_starts_at AT TIME ZONE 'Europe/Istanbul';
  v_d := v_local::date;
  v_t := extract(hour FROM v_local)::int * 60 + extract(minute FROM v_local)::int;
  v_e := v_t + p_duration;
  v_end := p_starts_at + make_interval(mins => p_duration);

  IF v_d < v_today - 30 OR (NOT coalesce(p_allow_past, false) AND p_starts_at < now() - interval '15 minutes') THEN
    RETURN 'VEYRA_PAST_TIME';
  END IF;
  IF v_d > v_today + v_settings.max_booking_days THEN RETURN 'VEYRA_TOO_FAR'; END IF;

  SELECT * INTO v_wh FROM working_hours w WHERE w.business_id = p_business AND w.weekday = extract(isodow FROM v_d)::int;
  IF NOT FOUND OR v_wh.is_closed THEN RETURN 'VEYRA_OUTSIDE_HOURS'; END IF;
  v_open := (extract(epoch FROM v_wh.open_time) / 60)::int;
  v_close := (extract(epoch FROM v_wh.close_time) / 60)::int;
  v_bs := CASE WHEN v_wh.break_start IS NULL OR v_wh.break_end IS NULL THEN NULL ELSE (extract(epoch FROM v_wh.break_start) / 60)::int END;
  v_be := CASE WHEN v_bs IS NULL THEN NULL ELSE (extract(epoch FROM v_wh.break_end) / 60)::int END;
  IF v_t < v_open OR v_e > v_close OR v_e > 1440 OR (v_bs IS NOT NULL AND v_t < v_be AND v_e > v_bs) THEN
    RETURN 'VEYRA_OUTSIDE_HOURS';
  END IF;

  IF EXISTS (
    SELECT 1 FROM time_slots ts
    WHERE ts.business_id = p_business
      AND (ts.employee_id IS NULL OR ts.employee_id = p_employee)
      AND tstzrange(ts.starts_at, ts.ends_at, '[)') && tstzrange(p_starts_at, v_end, '[)')
  ) THEN
    RETURN 'VEYRA_SLOT_BLOCKED';
  END IF;

  IF EXISTS (
    SELECT 1 FROM appointments a
    WHERE a.employee_id = p_employee
      AND (p_exclude IS NULL OR a.id <> p_exclude)
      AND (a.status IN ('pending_approval', 'confirmed', 'completed')
           OR (a.status = 'pending_payment' AND a.created_at > now() - make_interval(mins => v_settings.pending_payment_minutes)))
      AND tstzrange(a.starts_at, a.ends_at, '[)') && tstzrange(p_starts_at, v_end, '[)')
  ) THEN
    RETURN 'VEYRA_SLOT_TAKEN';
  END IF;
  RETURN NULL;
END;
$$;
REVOKE EXECUTE ON FUNCTION private.business_slot_problem(uuid, uuid, int, timestamptz, uuid, boolean) FROM PUBLIC, anon, authenticated;

-- Verbatim copy of 20261114200000_rango_security_hardening.sql:245-314; one change: the appointment overlap
-- filter also treats a completed appointment that has not ended yet as busy.
CREATE OR REPLACE FUNCTION private.get_available_slots(p_service uuid, p_employee uuid, p_date date, p_exclude uuid DEFAULT NULL)
RETURNS TABLE (slot_start timestamptz, slot_employee_id uuid)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = private, public
AS $$
DECLARE
  v_business uuid;
  v_duration int;
  v_settings platform_settings%ROWTYPE;
  v_wh working_hours%ROWTYPE;
  v_today date := (now() AT TIME ZONE 'Europe/Istanbul')::date;
  v_open int; v_close int; v_bs int; v_be int; v_t int;
  v_start timestamptz; v_end timestamptz;
  v_emp record;
BEGIN
  SELECT s.business_id, s.duration_minutes INTO v_business, v_duration
  FROM services s JOIN businesses b ON b.id = s.business_id
  WHERE s.id = p_service AND s.is_active AND b.status = 'approved' AND b.owner_id IS NOT NULL;
  IF v_business IS NULL THEN RETURN; END IF;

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
      AND EXISTS (SELECT 1 FROM employee_services es WHERE es.employee_id = e.id AND es.service_id = p_service)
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
            AND (a.status IN ('pending_approval','confirmed','pending_payment') OR (a.status = 'completed' AND a.ends_at > now()))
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

-- ===========================================================================
-- 6. Redefinitions (verbatim copies, one stated change each)
-- ===========================================================================

-- Verbatim copy of 20261124150000_appointment_decline_and_messages.sql:44-110; one change: 'complete' bills
-- commission only for appointments that did not come from the business itself.
CREATE OR REPLACE FUNCTION private.business_update_appointment(p_appointment uuid, p_action text, p_reason text DEFAULT '')
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = private, public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_appt appointments%ROWTYPE;
  v_business businesses%ROWTYPE;
  v_rate numeric(5,2);
  v_when text;
  v_refund boolean;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_auto boolean;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'VEYRA_AUTH_REQUIRED'; END IF;
  PERFORM private.assert_active_member();
  IF char_length(coalesce(v_reason, '')) > 500 THEN RAISE EXCEPTION 'VEYRA_INVALID_INPUT'; END IF;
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
      UPDATE appointments SET status = 'completed' WHERE id = v_appt.id;
      IF v_appt.source <> 'business' THEN
      SELECT commission_rate INTO v_rate FROM platform_settings WHERE id = 1;
      INSERT INTO commission_records (appointment_id, business_id, total_amount, commission_rate, commission_amount)
      VALUES (v_appt.id, v_appt.business_id, v_appt.total_price, v_rate, round(v_appt.total_price * v_rate / 100, 2))
      ON CONFLICT (appointment_id) DO NOTHING;
      END IF;
      PERFORM notify(v_appt.customer_id, 'review_request', 'Deneyiminizi değerlendirin',
        v_business.name || ' ziyaretiniz nasıldı? Yorumunuzu paylaşın.', '/randevularim');
    ELSE
      UPDATE appointments SET status = 'no_show' WHERE id = v_appt.id;
    END IF;
  ELSE
    RAISE EXCEPTION 'VEYRA_INVALID_INPUT';
  END IF;
END;
$$;

-- Verbatim copy of 20261120111919_paytr_review_fixes.sql:378-418; one change: appointment counts leave out
-- business-source appointments (not Rango bookings).
CREATE OR REPLACE FUNCTION private.admin_stats()
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'private', 'public'
AS $$
DECLARE
  v_result jsonb;
BEGIN
  IF NOT is_admin() THEN RAISE EXCEPTION 'VEYRA_FORBIDDEN'; END IF;
  SELECT jsonb_build_object(
    'customers', (SELECT count(*) FROM profiles WHERE role = 'customer'),
    'business_owners', (SELECT count(*) FROM profiles WHERE role = 'business'),
    'businesses', (SELECT count(*) FROM businesses),
    'businesses_pending', (SELECT count(*) FROM businesses WHERE status = 'pending'),
    'appointments', (SELECT count(*) FROM appointments WHERE status <> 'pending_payment' AND source <> 'business'),
    'appointments_completed', (SELECT count(*) FROM appointments WHERE status = 'completed' AND source <> 'business'),
    'appointments_upcoming', (SELECT count(*) FROM appointments WHERE status IN ('confirmed','pending_approval') AND starts_at > now() AND source <> 'business'),
    'deposits_collected', (SELECT coalesce(sum(amount), 0) FROM payments
                           WHERE status IN ('paid','refund_pending') AND coalesce(provider_payment_id, '') NOT LIKE 'TEST-%'),
    'refunded_total', (SELECT coalesce(sum(refunded_amount), 0) FROM payments
                       WHERE status = 'refunded' AND coalesce(provider_payment_id, '') NOT LIKE 'TEST-%'),
    'test_deposits', (SELECT coalesce(sum(amount), 0) FROM payments
                      WHERE status IN ('paid','refund_pending','refunded') AND provider_payment_id LIKE 'TEST-%'),
    'commission_total', (SELECT coalesce(sum(commission_amount), 0) FROM commission_records),
    'commission_pending', (SELECT coalesce(sum(commission_amount), 0) FROM commission_records WHERE status <> 'paid'),
    'gross_volume', (SELECT coalesce(sum(total_amount), 0) FROM commission_records),
    'refunds_pending', (SELECT count(*) FROM refund_requests WHERE status = 'pending'),
    'monthly', (
      SELECT coalesce(jsonb_agg(jsonb_build_object('month', to_char(m.month, 'YYYY-MM'), 'appointments', m.appts, 'commission', m.comm) ORDER BY m.month), '[]'::jsonb)
      FROM (
        SELECT gs.month,
          (SELECT count(*) FROM appointments a WHERE date_trunc('month', a.starts_at) = gs.month AND a.status IN ('confirmed','completed','pending_approval') AND a.source <> 'business') AS appts,
          (SELECT coalesce(sum(c.commission_amount), 0) FROM commission_records c WHERE date_trunc('month', c.created_at) = gs.month) AS comm
        FROM generate_series(date_trunc('month', now()) - interval '5 months', date_trunc('month', now()), interval '1 month') AS gs(month)
      ) m
    )
  ) INTO v_result;
  RETURN v_result;
END;
$$;

-- Verbatim copy of 20261124180000_field_agents_review_fixes.sql:168-202; one change: completed_appointments
-- counts Rango bookings only.
CREATE OR REPLACE FUNCTION private.field_agent_businesses()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = private, public
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF NOT private.is_field_agent() THEN RAISE EXCEPTION 'VEYRA_FORBIDDEN'; END IF;
  RETURN coalesce((
    SELECT jsonb_agg(row_to_json(x) ORDER BY x.referred_at DESC)
    FROM (
      SELECT b.id, b.name, b.slug, b.district, b.city, b.status, b.created_at, r.created_at AS referred_at,
             (b.status = 'rejected' AND r.agent_rejected_at IS NOT NULL) AS rejected_by_me,
             b.phone, b.cover_url IS NOT NULL AS has_cover,
             length(btrim(b.address)) >= 5 AS has_address,
             btrim(b.description) <> '' AS has_description,
             b.booking_count, b.rating_avg, b.review_count,
             p.full_name AS owner_name, p.phone AS owner_phone, p.email AS owner_email,
             (SELECT count(*) FROM services s WHERE s.business_id = b.id AND s.is_active) AS services,
             (SELECT count(*) FROM employees e WHERE e.business_id = b.id AND e.is_active) AS employees,
             (SELECT count(*) FROM working_hours h WHERE h.business_id = b.id AND NOT h.is_closed) AS open_days,
             (SELECT count(*) FROM appointments a WHERE a.business_id = b.id AND a.status = 'completed' AND a.source <> 'business') AS completed_appointments,
             (SELECT jsonb_build_object('amount', fb.amount, 'status', fb.status)
                FROM field_agent_bonuses fb WHERE fb.business_id = b.id AND fb.agent_id = v_uid) AS bonus
      FROM business_referrals r
      JOIN businesses b ON b.id = r.business_id
      LEFT JOIN profiles p ON p.id = b.owner_id AND p.deleted_at IS NULL
      WHERE r.agent_id = v_uid
    ) x
  ), '[]'::jsonb);
END;
$$;

-- Verbatim copy of 20261127150000_support_ai_consent_and_deletion_requests.sql:291-318; one change: the
-- business branch leaves out business-source appointments (the salon's own calendar rows are not obligations
-- towards Rango customers and must not block the owner's KVKK deletion).
CREATE OR REPLACE FUNCTION private.account_open_obligations(p_uid uuid)
RETURNS TABLE (upcoming_as_customer integer, upcoming_at_business integer, open_refunds integer)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = private, public
AS $$
  WITH settings AS (
    SELECT coalesce((SELECT pending_payment_minutes FROM platform_settings WHERE id = 1), 15) AS minutes
  ),
  owned AS (
    SELECT b.id FROM businesses b WHERE b.owner_id = p_uid
  ),
  active AS (
    SELECT a.customer_id, a.business_id
    FROM appointments a, settings s
    WHERE (a.customer_id = p_uid OR (a.business_id IN (SELECT id FROM owned) AND a.source <> 'business'))
      AND (a.status = 'pending_approval'
           OR (a.status = 'confirmed' AND a.starts_at > now())
           OR (a.status = 'pending_payment' AND a.starts_at > now()
               AND a.created_at > now() - make_interval(mins => s.minutes)))
  )
  SELECT
    (SELECT count(*)::int FROM active WHERE customer_id = p_uid),
    (SELECT count(*)::int FROM active WHERE business_id IN (SELECT id FROM owned)),
    (SELECT count(*)::int FROM refund_requests r
      WHERE r.status = 'pending' AND (r.customer_id = p_uid OR r.business_id IN (SELECT id FROM owned)));
$$;
REVOKE EXECUTE ON FUNCTION private.account_open_obligations(uuid) FROM PUBLIC, anon, authenticated;

-- ===========================================================================
-- 7. Owner RPCs
-- ===========================================================================

-- A business-entered appointment (phone, WhatsApp, walk-in). customer_id stays NULL: the card is the customer.
CREATE OR REPLACE FUNCTION private.business_create_appointment(p_business uuid, p_service uuid, p_employee uuid,
  p_starts_at timestamptz, p_request_key uuid, p_customer uuid DEFAULT NULL, p_customer_name text DEFAULT NULL,
  p_customer_phone text DEFAULT NULL, p_note text DEFAULT '', p_confirm_new boolean DEFAULT false,
  p_completed boolean DEFAULT false)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = private, public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_business businesses%ROWTYPE;
  v_service services%ROWTYPE;
  v_employee employees%ROWTYPE;
  v_name text := nullif(btrim(coalesce(p_customer_name, '')), '');
  v_phone text := nullif(btrim(coalesce(p_customer_phone, '')), '');
  v_key text;
  v_note text := btrim(coalesce(p_note, ''));
  v_completed boolean := coalesce(p_completed, false);
  v_today date := private.ist_date(now());
  v_hash text;
  v_card uuid;
  v_problem text;
  v_end timestamptz;
  v_id uuid;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'VEYRA_AUTH_REQUIRED'; END IF;
  PERFORM private.assert_active_member();
  IF p_business IS NULL OR NOT private.owns_business(p_business) THEN RAISE EXCEPTION 'VEYRA_NOT_FOUND'; END IF;
  IF p_request_key IS NULL OR p_service IS NULL OR p_employee IS NULL OR p_starts_at IS NULL THEN
    RAISE EXCEPTION 'VEYRA_INVALID_INPUT';
  END IF;
  IF p_customer IS NOT NULL THEN v_name := NULL; v_phone := NULL; END IF;
  v_key := private.phone_key(v_phone);

  v_hash := md5(jsonb_build_array('appointment', p_business, p_service, p_employee, extract(epoch FROM p_starts_at),
    p_customer, v_name, v_phone, v_note, coalesce(p_confirm_new, false), v_completed)::text);
  v_id := private.claim_request_key(p_business, p_request_key, 'appointment', v_hash);
  IF v_id IS NOT NULL THEN RETURN v_id; END IF;

  SELECT * INTO v_business FROM businesses WHERE id = p_business;
  IF v_business.status IN ('rejected', 'suspended') THEN RAISE EXCEPTION 'VEYRA_BOOKING_CLOSED'; END IF;

  SELECT * INTO v_service FROM services WHERE id = p_service AND business_id = p_business AND is_active;
  IF NOT FOUND THEN RAISE EXCEPTION 'VEYRA_NOT_FOUND'; END IF;
  SELECT * INTO v_employee FROM employees WHERE id = p_employee AND business_id = p_business AND is_active;
  IF NOT FOUND OR NOT EXISTS (SELECT 1 FROM employee_services es WHERE es.employee_id = p_employee AND es.service_id = p_service) THEN
    RAISE EXCEPTION 'VEYRA_NOT_FOUND';
  END IF;
  IF char_length(v_note) > 500 THEN RAISE EXCEPTION 'VEYRA_INVALID_INPUT'; END IF;

  -- One writer of new cards / appointments per business at a time (daily caps and duplicate check).
  PERFORM pg_advisory_xact_lock(hashtextextended('rango-business-entry:' || p_business::text, 0));
  IF (SELECT count(*) FROM appointments a
      WHERE a.business_id = p_business AND a.source = 'business' AND private.ist_date(a.created_at) = v_today) >= 300 THEN
    RAISE EXCEPTION 'VEYRA_LIMIT';
  END IF;

  IF p_customer IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM business_customers c WHERE c.id = p_customer AND c.business_id = p_business)
       OR NOT coalesce((SELECT d.listable FROM private.business_customer_display(p_customer) d), false) THEN
      RAISE EXCEPTION 'VEYRA_NOT_FOUND';
    END IF;
    v_card := p_customer;
  ELSE
    IF v_name IS NULL OR char_length(v_name) NOT BETWEEN 2 AND 120 THEN RAISE EXCEPTION 'VEYRA_INVALID_INPUT'; END IF;
    IF v_phone IS NOT NULL AND (char_length(v_phone) > 30 OR v_key IS NULL) THEN RAISE EXCEPTION 'VEYRA_INVALID_INPUT'; END IF;
    IF v_key IS NOT NULL AND NOT coalesce(p_confirm_new, false)
       AND EXISTS (SELECT 1 FROM private.business_cards_with_phone(p_business, v_key)) THEN
      RAISE EXCEPTION 'VEYRA_CUSTOMER_MATCH';
    END IF;
    IF (SELECT count(*) FROM business_customers c
        WHERE c.business_id = p_business AND c.profile_id IS NULL AND private.ist_date(c.created_at) = v_today) >= 200 THEN
      RAISE EXCEPTION 'VEYRA_LIMIT';
    END IF;
  END IF;

  PERFORM public.release_expired_holds(p_employee);
  v_problem := private.business_slot_problem(p_business, p_employee, v_service.duration_minutes, p_starts_at, NULL, true);
  IF v_problem IS NOT NULL THEN RAISE EXCEPTION '%', v_problem; END IF;
  v_end := p_starts_at + make_interval(mins => v_service.duration_minutes);
  -- "Tamamlandı olarak kaydet" only for a visit that is over.
  IF v_completed AND v_end > now() THEN RAISE EXCEPTION 'VEYRA_TOO_EARLY'; END IF;

  IF v_card IS NULL THEN
    INSERT INTO business_customers (business_id, full_name, phone, phone_key, created_by)
    VALUES (p_business, v_name, v_phone, v_key, v_uid)
    RETURNING id INTO v_card;
  END IF;

  BEGIN
    INSERT INTO appointments (customer_id, business_id, service_id, employee_id, starts_at, ends_at, status, source,
      business_customer_id, service_name, employee_name, duration_minutes, total_price, deposit_amount, remaining_amount,
      customer_note, cancellation_hours, approved_at)
    VALUES (NULL, p_business, v_service.id, v_employee.id, p_starts_at, v_end,
      CASE WHEN v_completed THEN 'completed' ELSE 'confirmed' END, 'business',
      v_card, v_service.name, v_employee.full_name, v_service.duration_minutes, v_service.price, 0, v_service.price,
      v_note, v_business.cancellation_hours, now())
    RETURNING id INTO v_id;
  EXCEPTION WHEN exclusion_violation THEN
    RAISE EXCEPTION 'VEYRA_SLOT_TAKEN';
  END;

  PERFORM private.store_request_key(p_business, p_request_key, 'appointment', v_hash, v_id);
  RETURN v_id;
END;
$$;

-- Moves a business-entered appointment ("Saati değiştir"). Rango bookings are moved only by their customer.
CREATE OR REPLACE FUNCTION private.business_reschedule_appointment(p_appointment uuid, p_employee uuid, p_starts_at timestamptz,
  p_request_key uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = private, public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_appt appointments%ROWTYPE;
  v_employee employees%ROWTYPE;
  v_hash text;
  v_problem text;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'VEYRA_AUTH_REQUIRED'; END IF;
  PERFORM private.assert_active_member();
  IF p_appointment IS NULL OR p_employee IS NULL OR p_starts_at IS NULL OR p_request_key IS NULL THEN
    RAISE EXCEPTION 'VEYRA_INVALID_INPUT';
  END IF;
  SELECT * INTO v_appt FROM appointments WHERE id = p_appointment FOR UPDATE;
  IF NOT FOUND OR NOT private.owns_business(v_appt.business_id) THEN RAISE EXCEPTION 'VEYRA_NOT_FOUND'; END IF;

  v_hash := md5(jsonb_build_array('reschedule', p_appointment, p_employee, extract(epoch FROM p_starts_at))::text);
  IF private.claim_request_key(v_appt.business_id, p_request_key, 'reschedule', v_hash) IS NOT NULL THEN RETURN; END IF;

  IF v_appt.source <> 'business' OR v_appt.status <> 'confirmed' THEN RAISE EXCEPTION 'VEYRA_INVALID_STATE'; END IF;
  SELECT * INTO v_employee FROM employees WHERE id = p_employee AND business_id = v_appt.business_id AND is_active;
  IF NOT FOUND OR (v_appt.service_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM employee_services es WHERE es.employee_id = p_employee AND es.service_id = v_appt.service_id)) THEN
    RAISE EXCEPTION 'VEYRA_NOT_FOUND';
  END IF;

  PERFORM public.release_expired_holds(p_employee);
  v_problem := private.business_slot_problem(v_appt.business_id, p_employee, v_appt.duration_minutes, p_starts_at, v_appt.id, true);
  IF v_problem IS NOT NULL THEN RAISE EXCEPTION '%', v_problem; END IF;

  BEGIN
    UPDATE appointments SET
      starts_at = p_starts_at,
      ends_at = p_starts_at + make_interval(mins => v_appt.duration_minutes),
      employee_id = p_employee,
      employee_name = v_employee.full_name
    WHERE id = v_appt.id;
  EXCEPTION WHEN exclusion_violation THEN
    RAISE EXCEPTION 'VEYRA_SLOT_TAKEN';
  END;

  PERFORM private.store_request_key(v_appt.business_id, p_request_key, 'reschedule', v_hash, v_appt.id);
END;
$$;

-- Free start times for the owner's time grid (p_step minutes from opening time). p_employee NULL: every active
-- employee linked to the service. Past times only with p_include_past (back-dated entries, up to 30 days).
-- p_exclude: the appointment being moved ("Saati değiştir"), so its own time is offered too. A move keeps the
-- appointment's own service and duration (as business_reschedule_appointment does), even if the service was
-- changed or deactivated since: p_service must be that appointment's service.
CREATE OR REPLACE FUNCTION private.business_free_slots(p_business uuid, p_service uuid, p_employee uuid, p_date date,
  p_step int DEFAULT 15, p_include_past boolean DEFAULT false, p_exclude uuid DEFAULT NULL)
RETURNS TABLE (slot_start timestamptz, employee_id uuid)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = private, public
AS $$
DECLARE
  v_duration int;
  v_svc uuid;
  v_wh working_hours%ROWTYPE;
  v_past boolean := coalesce(p_include_past, false);
  v_open int; v_close int; v_t int;
  v_start timestamptz;
  v_emp record;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'VEYRA_AUTH_REQUIRED'; END IF;
  PERFORM private.assert_active_member();
  IF p_business IS NULL OR NOT private.owns_business(p_business) THEN RAISE EXCEPTION 'VEYRA_NOT_FOUND'; END IF;
  IF p_date IS NULL OR p_step IS NULL OR p_step NOT BETWEEN 5 AND 60 THEN RAISE EXCEPTION 'VEYRA_INVALID_INPUT'; END IF;
  IF p_exclude IS NOT NULL THEN
    SELECT a.duration_minutes, a.service_id INTO v_duration, v_svc FROM appointments a
    WHERE a.id = p_exclude AND a.business_id = p_business AND a.source = 'business' AND a.status = 'confirmed';
    IF NOT FOUND THEN RAISE EXCEPTION 'VEYRA_NOT_FOUND'; END IF;
    IF p_service IS DISTINCT FROM v_svc THEN RAISE EXCEPTION 'VEYRA_INVALID_INPUT'; END IF;
  ELSE
    SELECT s.duration_minutes, s.id INTO v_duration, v_svc FROM services s
    WHERE s.id = p_service AND s.business_id = p_business AND s.is_active;
    IF NOT FOUND THEN RAISE EXCEPTION 'VEYRA_NOT_FOUND'; END IF;
  END IF;
  IF p_employee IS NOT NULL AND NOT EXISTS (SELECT 1 FROM employees e WHERE e.id = p_employee AND e.business_id = p_business) THEN
    RAISE EXCEPTION 'VEYRA_NOT_FOUND';
  END IF;

  SELECT * INTO v_wh FROM working_hours w WHERE w.business_id = p_business AND w.weekday = extract(isodow FROM p_date)::int;
  IF NOT FOUND OR v_wh.is_closed THEN RETURN; END IF;
  v_open := (extract(epoch FROM v_wh.open_time) / 60)::int;
  v_close := (extract(epoch FROM v_wh.close_time) / 60)::int;

  FOR v_emp IN
    SELECT e.id FROM employees e
    WHERE e.business_id = p_business AND e.is_active
      AND (p_employee IS NULL OR e.id = p_employee)
      -- A moved appointment whose service was deleted (service_id NULL) may go to any employee, as in the reschedule.
      AND (v_svc IS NULL OR EXISTS (SELECT 1 FROM employee_services es WHERE es.employee_id = e.id AND es.service_id = v_svc))
    ORDER BY e.sort_order, e.full_name
  LOOP
    v_t := v_open;
    WHILE v_t + v_duration <= v_close LOOP
      v_start := (p_date::timestamp + make_interval(mins => v_t)) AT TIME ZONE 'Europe/Istanbul';
      IF (v_past OR v_start >= now() - interval '15 minutes')
         AND private.business_slot_problem(p_business, v_emp.id, v_duration, v_start, p_exclude, v_past) IS NULL THEN
        slot_start := v_start;
        employee_id := v_emp.id;
        RETURN NEXT;
      END IF;
      v_t := v_t + p_step;
    END LOOP;
  END LOOP;
END;
$$;

-- Creates a card the business enters itself, or edits a card (NULL = unchanged; '' phone = clear).
CREATE OR REPLACE FUNCTION private.business_save_customer(p_business uuid, p_request_key uuid, p_customer uuid DEFAULT NULL,
  p_full_name text DEFAULT NULL, p_phone text DEFAULT NULL, p_note text DEFAULT NULL, p_confirm_new boolean DEFAULT false)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = private, public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_status text;
  v_card business_customers%ROWTYPE;
  v_name text := CASE WHEN p_full_name IS NULL THEN NULL ELSE btrim(p_full_name) END;
  v_phone text := CASE WHEN p_phone IS NULL THEN NULL ELSE btrim(p_phone) END;
  v_note text := CASE WHEN p_note IS NULL THEN NULL ELSE btrim(p_note) END;
  v_key text;
  v_hash text;
  v_id uuid;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'VEYRA_AUTH_REQUIRED'; END IF;
  PERFORM private.assert_active_member();
  IF p_business IS NULL OR NOT private.owns_business(p_business) THEN RAISE EXCEPTION 'VEYRA_NOT_FOUND'; END IF;
  IF p_request_key IS NULL THEN RAISE EXCEPTION 'VEYRA_INVALID_INPUT'; END IF;

  v_hash := md5(jsonb_build_array('customer', p_business, p_customer, v_name, v_phone, v_note, coalesce(p_confirm_new, false))::text);
  v_id := private.claim_request_key(p_business, p_request_key, 'customer', v_hash);
  IF v_id IS NOT NULL THEN RETURN v_id; END IF;

  IF char_length(coalesce(v_note, '')) > 500 THEN RAISE EXCEPTION 'VEYRA_INVALID_INPUT'; END IF;
  IF v_name IS NOT NULL AND v_name <> '' AND char_length(v_name) NOT BETWEEN 2 AND 120 THEN RAISE EXCEPTION 'VEYRA_INVALID_INPUT'; END IF;
  IF v_phone IS NOT NULL AND v_phone <> '' THEN
    v_key := private.phone_key(v_phone);
    IF char_length(v_phone) > 30 OR v_key IS NULL THEN RAISE EXCEPTION 'VEYRA_INVALID_INPUT'; END IF;
  END IF;

  IF p_customer IS NULL THEN
    SELECT b.status INTO v_status FROM businesses b WHERE b.id = p_business;
    IF v_status IN ('rejected', 'suspended') THEN RAISE EXCEPTION 'VEYRA_BOOKING_CLOSED'; END IF;
    IF v_name IS NULL OR v_name = '' THEN RAISE EXCEPTION 'VEYRA_INVALID_INPUT'; END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('rango-business-entry:' || p_business::text, 0));
    IF v_key IS NOT NULL AND NOT coalesce(p_confirm_new, false)
       AND EXISTS (SELECT 1 FROM private.business_cards_with_phone(p_business, v_key)) THEN
      RAISE EXCEPTION 'VEYRA_CUSTOMER_MATCH';
    END IF;
    IF (SELECT count(*) FROM business_customers c
        WHERE c.business_id = p_business AND c.profile_id IS NULL
          AND private.ist_date(c.created_at) = private.ist_date(now())) >= 200 THEN
      RAISE EXCEPTION 'VEYRA_LIMIT';
    END IF;
    INSERT INTO business_customers (business_id, full_name, phone, phone_key, note, created_by)
    VALUES (p_business, v_name, nullif(v_phone, ''), v_key, coalesce(v_note, ''), v_uid)
    RETURNING id INTO v_id;
  ELSE
    SELECT * INTO v_card FROM business_customers c WHERE c.id = p_customer AND c.business_id = p_business FOR UPDATE;
    IF NOT FOUND OR NOT coalesce((SELECT d.listable FROM private.business_customer_display(p_customer) d), false) THEN
      RAISE EXCEPTION 'VEYRA_NOT_FOUND';
    END IF;
    IF v_card.erased_at IS NOT NULL THEN RAISE EXCEPTION 'VEYRA_INVALID_STATE'; END IF;
    -- A card the business entered itself always keeps a name.
    IF v_card.profile_id IS NULL AND v_name = '' THEN RAISE EXCEPTION 'VEYRA_INVALID_INPUT'; END IF;
    UPDATE business_customers SET
      full_name = CASE WHEN v_name IS NULL THEN full_name ELSE nullif(v_name, '') END,
      phone = CASE WHEN v_phone IS NULL THEN phone ELSE nullif(v_phone, '') END,
      phone_key = CASE WHEN v_phone IS NULL THEN phone_key ELSE v_key END,
      note = coalesce(v_note, note),
      updated_at = now()
    WHERE id = v_card.id;
    v_id := v_card.id;
  END IF;

  PERFORM private.store_request_key(p_business, p_request_key, 'customer', v_hash, v_id);
  RETURN v_id;
END;
$$;

-- "Randevuları bu karta taşı": the appointments of a card the business entered itself (p_from) move onto another
-- card of the same business (p_to, e.g. the person's Rango card created by a later booking). The owner confirms
-- it first; nothing is ever merged automatically. p_from's note is kept on p_to (appended, at most 500
-- characters) and, for a card the business entered itself without a phone, its phone; then p_from is deleted.
-- The request key is scoped to p_to's business (p_to survives, so a retry still finds it).
CREATE OR REPLACE FUNCTION private.business_move_customer_appointments(p_from uuid, p_to uuid, p_request_key uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = private, public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_business uuid;
  v_hash text;
  v_from business_customers%ROWTYPE;
  v_to business_customers%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'VEYRA_AUTH_REQUIRED'; END IF;
  PERFORM private.assert_active_member();
  IF p_from IS NULL OR p_to IS NULL OR p_request_key IS NULL OR p_from = p_to THEN RAISE EXCEPTION 'VEYRA_INVALID_INPUT'; END IF;
  SELECT c.business_id INTO v_business FROM business_customers c WHERE c.id = p_to;
  IF NOT FOUND OR NOT private.owns_business(v_business) THEN RAISE EXCEPTION 'VEYRA_NOT_FOUND'; END IF;

  v_hash := md5(jsonb_build_array('move', p_from, p_to)::text);
  IF private.claim_request_key(v_business, p_request_key, 'move', v_hash) IS NOT NULL THEN RETURN; END IF;

  -- Both cards locked in id order: two moves between the same cards cannot deadlock.
  PERFORM 1 FROM business_customers c WHERE c.id IN (p_from, p_to) ORDER BY c.id FOR UPDATE;
  SELECT * INTO v_from FROM business_customers c WHERE c.id = p_from;
  SELECT * INTO v_to FROM business_customers c WHERE c.id = p_to;
  IF v_from.id IS NULL OR v_from.business_id <> v_business OR v_to.business_id <> v_business
     OR NOT coalesce((SELECT d.listable FROM private.business_customer_display(v_from.id) d), false)
     OR NOT coalesce((SELECT d.listable FROM private.business_customer_display(v_to.id) d), false) THEN
    RAISE EXCEPTION 'VEYRA_NOT_FOUND';
  END IF;
  IF v_from.profile_id IS NOT NULL THEN RAISE EXCEPTION 'VEYRA_INVALID_INPUT'; END IF;  -- a Rango card is never moved away
  IF v_from.erased_at IS NOT NULL OR v_to.erased_at IS NOT NULL THEN RAISE EXCEPTION 'VEYRA_INVALID_STATE'; END IF;

  -- A card the business entered itself only holds business-source rows (customer_id NULL), so the card-link
  -- trigger leaves them as they are; the composite foreign key keeps them in this business.
  UPDATE appointments SET business_customer_id = v_to.id
  WHERE business_customer_id = v_from.id AND business_id = v_business;

  UPDATE business_customers SET
    note = CASE WHEN v_from.note = '' THEN note
                WHEN btrim(note) = '' THEN v_from.note
                ELSE left(note || ' · ' || v_from.note, 500) END,
    phone = CASE WHEN profile_id IS NULL AND phone IS NULL THEN v_from.phone ELSE phone END,
    phone_key = CASE WHEN profile_id IS NULL AND phone IS NULL THEN v_from.phone_key ELSE phone_key END,
    updated_at = now()
  WHERE id = v_to.id;
  DELETE FROM business_customers WHERE id = v_from.id;

  PERFORM private.store_request_key(v_business, p_request_key, 'move', v_hash, v_to.id);
END;
$$;

-- Public wrappers -----------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.business_create_appointment(p_business uuid, p_service uuid, p_employee uuid,
  p_starts_at timestamptz, p_request_key uuid, p_customer uuid DEFAULT NULL, p_customer_name text DEFAULT NULL,
  p_customer_phone text DEFAULT NULL, p_note text DEFAULT '', p_confirm_new boolean DEFAULT false,
  p_completed boolean DEFAULT false)
RETURNS uuid
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $$ SELECT private.business_create_appointment(p_business, p_service, p_employee, p_starts_at, p_request_key, p_customer,
  p_customer_name, p_customer_phone, p_note, p_confirm_new, p_completed); $$;

CREATE OR REPLACE FUNCTION public.business_reschedule_appointment(p_appointment uuid, p_employee uuid, p_starts_at timestamptz,
  p_request_key uuid)
RETURNS void
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $$ SELECT private.business_reschedule_appointment(p_appointment, p_employee, p_starts_at, p_request_key); $$;

CREATE OR REPLACE FUNCTION public.business_free_slots(p_business uuid, p_service uuid, p_employee uuid, p_date date,
  p_step int DEFAULT 15, p_include_past boolean DEFAULT false, p_exclude uuid DEFAULT NULL)
RETURNS TABLE (slot_start timestamptz, employee_id uuid)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$ SELECT * FROM private.business_free_slots(p_business, p_service, p_employee, p_date, p_step, p_include_past, p_exclude); $$;

CREATE OR REPLACE FUNCTION public.business_save_customer(p_business uuid, p_request_key uuid, p_customer uuid DEFAULT NULL,
  p_full_name text DEFAULT NULL, p_phone text DEFAULT NULL, p_note text DEFAULT NULL, p_confirm_new boolean DEFAULT false)
RETURNS uuid
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $$ SELECT private.business_save_customer(p_business, p_request_key, p_customer, p_full_name, p_phone, p_note, p_confirm_new); $$;

CREATE OR REPLACE FUNCTION public.business_move_customer_appointments(p_from uuid, p_to uuid, p_request_key uuid)
RETURNS void
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $$ SELECT private.business_move_customer_appointments(p_from, p_to, p_request_key); $$;

REVOKE EXECUTE ON FUNCTION private.business_create_appointment(uuid, uuid, uuid, timestamptz, uuid, uuid, text, text, text, boolean, boolean) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.business_create_appointment(uuid, uuid, uuid, timestamptz, uuid, uuid, text, text, text, boolean, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.business_create_appointment(uuid, uuid, uuid, timestamptz, uuid, uuid, text, text, text, boolean, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.business_create_appointment(uuid, uuid, uuid, timestamptz, uuid, uuid, text, text, text, boolean, boolean) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION private.business_reschedule_appointment(uuid, uuid, timestamptz, uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.business_reschedule_appointment(uuid, uuid, timestamptz, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.business_reschedule_appointment(uuid, uuid, timestamptz, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.business_reschedule_appointment(uuid, uuid, timestamptz, uuid) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION private.business_free_slots(uuid, uuid, uuid, date, int, boolean, uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.business_free_slots(uuid, uuid, uuid, date, int, boolean, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.business_free_slots(uuid, uuid, uuid, date, int, boolean, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.business_free_slots(uuid, uuid, uuid, date, int, boolean, uuid) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION private.business_save_customer(uuid, uuid, uuid, text, text, text, boolean) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.business_save_customer(uuid, uuid, uuid, text, text, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.business_save_customer(uuid, uuid, uuid, text, text, text, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.business_save_customer(uuid, uuid, uuid, text, text, text, boolean) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION private.business_move_customer_appointments(uuid, uuid, uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.business_move_customer_appointments(uuid, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.business_move_customer_appointments(uuid, uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.business_move_customer_appointments(uuid, uuid, uuid) TO authenticated, service_role;

RESET lock_timeout;

NOTIFY pgrst, 'reload schema';

COMMIT;
