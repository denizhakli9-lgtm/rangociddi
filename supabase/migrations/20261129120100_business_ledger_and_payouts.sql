/*
  # Business panel (2/2): Gelir & Gider ledger, Rango -> business transfers

  1. `business_ledger_entries`: what the business records itself. Collections at the salon (several per
     appointment; the channel is the appointment's source), refunds of a collection, general expenses.
     Nothing is inferred from appointment status. Voided rows stay (shown as "Silindi", not summed).
     A collection may close the bill (closes_due: the rest is waived, e.g. a discount) and, after a
     cancellation, be kept by the business (retained_at: a cancellation fee, not owed back).
  2. `business_payouts` (+ items, + deductions): a transfer Rango made to the business, recorded by an admin.
     PayTR sends no transfer data, so a transfer exists only when it is recorded. Items are the real deposits
     (PAYTR-, payment_type deposit, amount > 0) it settled; deductions (commission, PayTR fee, other) make the
     wired amount = gross - deductions. A payment is in at most one active (non-voided) payout. Commission
     deductions mark the commission record paid (restored when the payout is voided).
  3. One money function, private.appointment_money(appointment), feeds the appointment extras, the customer
     cards and the ledger: deposit state (none/test/pending/refund_pending/refunded/transferred/legacy/eligible/
     after_appointment/needs_review), collected/refunded/net, price due at the salon, collection status.
     'legacy': a real deposit paid before ledger_settings.deposits_tracked_since (may have been settled outside
     the system; an admin reconciles it, it is never "Rango'dan aktarım bekleniyor"). business_ledger computes
     the open receivables set-based with the same due rule.
  4. Owner RPCs: business_record_collection, business_record_refund, business_retain_collection,
     business_add_expense, business_void_ledger_entry, business_appointment_extras, business_ledger,
     business_customer_list, business_customer_detail, business_erase_customer. Admin RPCs:
     admin_payout_candidates, admin_record_business_payout, admin_void_business_payout, admin_business_payouts.
     Money writes take a mandatory request key (private.request_keys, 20261129120000).
  5. A transferred deposit cannot be refunded through the payment flows (an admin voids the payout first).
  Periods are Istanbul calendar dates (private.ist_date) throughout.
  One transaction; appointments, payments, businesses and commission_records are locked first (the order live
  booking transactions use).
*/

BEGIN;

SET lock_timeout = '5s';
LOCK TABLE public.appointments, public.payments, public.businesses, public.commission_records IN SHARE ROW EXCLUSIVE MODE;

-- ===========================================================================
-- 1. Tables
-- ===========================================================================
CREATE TABLE IF NOT EXISTS public.business_ledger_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('collection', 'refund', 'expense')),
  appointment_id uuid NULL,
  related_entry_id uuid NULL,
  amount numeric(10,2) NOT NULL CHECK (amount > 0 AND amount <= 1000000),
  method text NULL CHECK (method IN ('cash', 'card', 'bank_transfer', 'other')),
  category text NULL CHECK (category IN ('rent', 'salary', 'supplies', 'other')),
  entry_date date NOT NULL,
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 200),
  created_by uuid NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  voided_at timestamptz NULL,
  voided_by uuid NULL,
  void_reason text NULL CHECK (void_reason IS NULL OR char_length(void_reason) <= 200),
  -- This collection settled the bill: nothing stays open (the rest was waived, e.g. a discount).
  closes_due boolean NOT NULL DEFAULT false,
  -- Kept by the business after the appointment was cancelled or rejected (not owed back).
  retained_at timestamptz NULL,
  CONSTRAINT business_ledger_entries_id_business_key UNIQUE (id, business_id),
  CONSTRAINT business_ledger_entries_closes_due_check CHECK (kind = 'collection' OR NOT closes_due),
  CONSTRAINT business_ledger_entries_retained_check CHECK (kind = 'collection' OR retained_at IS NULL),
  CONSTRAINT business_ledger_entries_appointment_fkey FOREIGN KEY (appointment_id, business_id)
    REFERENCES public.appointments (id, business_id) ON DELETE RESTRICT,
  CONSTRAINT business_ledger_entries_related_fkey FOREIGN KEY (related_entry_id, business_id)
    REFERENCES public.business_ledger_entries (id, business_id) ON DELETE RESTRICT,
  CONSTRAINT business_ledger_entries_kind_appointment_check CHECK ((kind = 'expense') = (appointment_id IS NULL)),
  CONSTRAINT business_ledger_entries_kind_category_check CHECK (kind <> 'expense' OR category IS NOT NULL),
  CONSTRAINT business_ledger_entries_kind_method_check CHECK (kind = 'expense' OR method IS NOT NULL),
  CONSTRAINT business_ledger_entries_kind_related_check CHECK ((kind = 'refund') = (related_entry_id IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS business_ledger_entries_date_idx ON public.business_ledger_entries (business_id, entry_date);
CREATE INDEX IF NOT EXISTS business_ledger_entries_appointment_idx ON public.business_ledger_entries (appointment_id);
CREATE INDEX IF NOT EXISTS business_ledger_entries_related_idx ON public.business_ledger_entries (related_entry_id);

CREATE TABLE IF NOT EXISTS public.business_payouts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE RESTRICT,
  gross_amount numeric(10,2) NOT NULL CHECK (gross_amount > 0),
  deduction_amount numeric(10,2) NOT NULL DEFAULT 0 CHECK (deduction_amount >= 0),
  amount numeric(10,2) NOT NULL CHECK (amount >= 0 AND amount = gross_amount - deduction_amount),
  transferred_on date NOT NULL,
  reference text NOT NULL DEFAULT '' CHECK (char_length(reference) <= 100),
  note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 300),
  created_by uuid NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  voided_at timestamptz NULL,
  voided_by uuid NULL,
  void_reason text NULL CHECK (void_reason IS NULL OR char_length(void_reason) <= 200),
  CONSTRAINT business_payouts_id_business_key UNIQUE (id, business_id)
);
CREATE INDEX IF NOT EXISTS business_payouts_business_idx ON public.business_payouts (business_id, transferred_on);

CREATE TABLE IF NOT EXISTS public.business_payout_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payout_id uuid NOT NULL,
  business_id uuid NOT NULL,
  payment_id uuid NOT NULL,
  amount numeric(10,2) NOT NULL CHECK (amount > 0),
  voided boolean NOT NULL DEFAULT false,
  CONSTRAINT business_payout_items_payout_fkey FOREIGN KEY (payout_id, business_id)
    REFERENCES public.business_payouts (id, business_id) ON DELETE CASCADE,
  CONSTRAINT business_payout_items_payment_fkey FOREIGN KEY (payment_id, business_id)
    REFERENCES public.payments (id, business_id) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX IF NOT EXISTS payout_items_one_active ON public.business_payout_items (payment_id) WHERE NOT voided;
CREATE INDEX IF NOT EXISTS business_payout_items_payout_idx ON public.business_payout_items (payout_id, business_id);
CREATE INDEX IF NOT EXISTS business_payout_items_payment_idx ON public.business_payout_items (payment_id, business_id);

CREATE TABLE IF NOT EXISTS public.business_payout_deductions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payout_id uuid NOT NULL,
  business_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('commission', 'provider_fee', 'other')),
  amount numeric(10,2) NOT NULL CHECK (amount > 0),
  commission_record_id uuid NULL REFERENCES public.commission_records(id) ON DELETE RESTRICT,
  previous_status text NULL,
  note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 200),
  voided boolean NOT NULL DEFAULT false,
  CONSTRAINT business_payout_deductions_payout_fkey FOREIGN KEY (payout_id, business_id)
    REFERENCES public.business_payouts (id, business_id) ON DELETE CASCADE,
  CONSTRAINT business_payout_deductions_commission_check CHECK ((kind = 'commission') = (commission_record_id IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS payout_deductions_one_active ON public.business_payout_deductions (commission_record_id)
  WHERE commission_record_id IS NOT NULL AND NOT voided;
CREATE INDEX IF NOT EXISTS business_payout_deductions_payout_idx ON public.business_payout_deductions (payout_id, business_id);

-- Grants and policies: read-only for clients, written only by the RPCs below.
ALTER TABLE public.business_ledger_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.business_payouts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.business_payout_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.business_payout_deductions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.business_ledger_entries, public.business_payouts, public.business_payout_items,
  public.business_payout_deductions FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.business_ledger_entries, public.business_payouts, public.business_payout_items,
  public.business_payout_deductions TO authenticated;
GRANT ALL ON public.business_ledger_entries, public.business_payouts, public.business_payout_items,
  public.business_payout_deductions TO service_role;

-- The business's own bookkeeping: owner only.
DROP POLICY IF EXISTS "business_ledger_entries_select_owner" ON public.business_ledger_entries;
CREATE POLICY "business_ledger_entries_select_owner" ON public.business_ledger_entries FOR SELECT TO authenticated
  USING (
    ((SELECT auth.jwt()) ->> 'is_anonymous')::boolean IS NOT TRUE
    AND (SELECT private.is_active_member())
    AND private.owns_business(business_id)
  );

-- Transfers: the business and Rango's admins.
DROP POLICY IF EXISTS "business_payouts_select" ON public.business_payouts;
CREATE POLICY "business_payouts_select" ON public.business_payouts FOR SELECT TO authenticated
  USING (
    ((SELECT auth.jwt()) ->> 'is_anonymous')::boolean IS NOT TRUE
    AND (SELECT private.is_active_member())
    AND (private.owns_business(business_id) OR (SELECT private.is_admin()))
  );
DROP POLICY IF EXISTS "business_payout_items_select" ON public.business_payout_items;
CREATE POLICY "business_payout_items_select" ON public.business_payout_items FOR SELECT TO authenticated
  USING (
    ((SELECT auth.jwt()) ->> 'is_anonymous')::boolean IS NOT TRUE
    AND (SELECT private.is_active_member())
    AND (private.owns_business(business_id) OR (SELECT private.is_admin()))
  );
DROP POLICY IF EXISTS "business_payout_deductions_select" ON public.business_payout_deductions;
CREATE POLICY "business_payout_deductions_select" ON public.business_payout_deductions FOR SELECT TO authenticated
  USING (
    ((SELECT auth.jwt()) ->> 'is_anonymous')::boolean IS NOT TRUE
    AND (SELECT private.is_active_member())
    AND (private.owns_business(business_id) OR (SELECT private.is_admin()))
  );

-- A deposit that was transferred to the business is not refunded through the payment flows: an admin voids
-- the payout first (the reversal is then explicit).
CREATE OR REPLACE FUNCTION private.guard_transferred_payment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = private, public
AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM business_payout_items i WHERE i.payment_id = NEW.id AND NOT i.voided) THEN
    RAISE EXCEPTION 'VEYRA_ALREADY_TRANSFERRED';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION private.guard_transferred_payment() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS payments_guard_transferred ON public.payments;
CREATE TRIGGER payments_guard_transferred
  BEFORE UPDATE OF status ON public.payments
  FOR EACH ROW
  WHEN (NEW.status IN ('refund_pending', 'refunded') AND OLD.status IS DISTINCT FROM NEW.status)
  EXECUTE FUNCTION private.guard_transferred_payment();

-- Account erasure (20261129120000), plus the ledger and transfer texts:
-- (a) the erased person: their cards, the salon's texts on the appointments it entered on those cards, and the
--     ledger texts (descriptions, void reasons) of every appointment on those cards (refund notes name the person);
-- (b) an erased owner: every card of their businesses, the salon's texts on its own appointments, every ledger
--     and transfer text of those businesses, and their request keys.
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
  UPDATE business_ledger_entries e SET description = '', void_reason = NULL
  FROM appointments a JOIN business_customers c ON c.id = a.business_customer_id AND c.business_id = a.business_id
  WHERE c.profile_id = NEW.id AND e.appointment_id = a.id AND e.business_id = a.business_id
    AND (e.description <> '' OR e.void_reason IS NOT NULL);

  UPDATE business_customers c SET
    full_name = CASE WHEN c.profile_id IS NULL THEN 'Silinmiş müşteri' ELSE NULL END,
    phone = NULL, phone_key = NULL, note = '',
    erased_at = coalesce(c.erased_at, now()), updated_at = now()
  WHERE c.business_id IN (SELECT b.id FROM businesses b WHERE b.owner_id = NEW.id);
  UPDATE appointments a SET customer_note = '', cancellation_reason = NULL
  WHERE a.business_id IN (SELECT b.id FROM businesses b WHERE b.owner_id = NEW.id)
    AND a.source = 'business' AND (a.customer_note <> '' OR a.cancellation_reason IS NOT NULL);
  UPDATE business_ledger_entries e SET description = '', void_reason = NULL
  WHERE (e.description <> '' OR e.void_reason IS NOT NULL)
    AND e.business_id IN (SELECT b.id FROM businesses b WHERE b.owner_id = NEW.id);
  UPDATE business_payouts po SET note = '', void_reason = NULL
  WHERE (po.note <> '' OR po.void_reason IS NOT NULL)
    AND po.business_id IN (SELECT b.id FROM businesses b WHERE b.owner_id = NEW.id);
  UPDATE business_payout_deductions d SET note = ''
  WHERE d.note <> '' AND d.business_id IN (SELECT b.id FROM businesses b WHERE b.owner_id = NEW.id);
  DELETE FROM request_keys k WHERE k.scope IN (SELECT b.id FROM businesses b WHERE b.owner_id = NEW.id);
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION private.erase_business_customer_data() FROM PUBLIC, anon, authenticated;

-- ===========================================================================
-- 2. Money state of one appointment (the only place these rules live)
-- ===========================================================================
CREATE OR REPLACE FUNCTION private.appointment_money(p_appt uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = private, public
AS $$
DECLARE
  v_a appointments%ROWTYPE;
  v_since timestamptz;
  v_dep_since timestamptz;
  v_pay payments%ROWTYPE;
  v_state text;
  v_transferred_on date;
  v_real numeric(12,2);
  v_gross numeric(12,2);
  v_ref numeric(12,2);
  v_net numeric(12,2);
  v_owed_back numeric(12,2);
  v_closed boolean;
  v_retained boolean;
  v_price_due numeric(12,2);
  v_due numeric(12,2);
  v_status text;
  v_last_method text;
  v_last_on date;
  v_list jsonb;
BEGIN
  SELECT * INTO v_a FROM appointments WHERE id = p_appt;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT s.tracking_since, s.deposits_tracked_since INTO v_since, v_dep_since FROM ledger_settings s WHERE s.id = 1;

  -- Online deposit (kapora): the booking's deposit row with a non-zero amount.
  SELECT * INTO v_pay FROM payments p
  WHERE p.appointment_id = v_a.id AND p.payment_type = 'deposit' AND p.amount > 0
  ORDER BY p.created_at DESC, p.id DESC LIMIT 1;
  IF NOT FOUND THEN v_state := 'none';
  ELSIF v_pay.status = 'pending' THEN v_state := 'pending';
  ELSIF v_pay.status NOT IN ('paid', 'refund_pending', 'refunded') THEN v_state := 'none';   -- expired / released hold
  ELSIF coalesce(v_pay.provider_payment_id, '') NOT LIKE 'PAYTR-%' THEN v_state := 'test';     -- no money moved
  ELSIF v_pay.status = 'refund_pending' THEN v_state := 'refund_pending';
  ELSIF v_pay.status = 'refunded' THEN v_state := 'refunded';
  ELSE
    SELECT po.transferred_on INTO v_transferred_on
    FROM business_payout_items i JOIN business_payouts po ON po.id = i.payout_id
    WHERE i.payment_id = v_pay.id AND NOT i.voided AND po.voided_at IS NULL
    LIMIT 1;
    IF FOUND THEN v_state := 'transferred';
    -- Paid before transfers were tracked: it may have been settled outside the system (admin reconciles it).
    ELSIF coalesce(v_pay.paid_at, v_pay.created_at) < v_dep_since THEN v_state := 'legacy';
    ELSIF v_a.status IN ('completed', 'no_show') OR (v_a.status = 'cancelled' AND v_a.cancelled_by = 'customer') THEN
      v_state := 'eligible';
    ELSIF v_a.status IN ('pending_approval', 'confirmed') THEN v_state := 'after_appointment';
    ELSE v_state := 'needs_review';   -- rejected / cancelled by business, admin or system with the deposit kept: admin decides
    END IF;
  END IF;

  SELECT coalesce(sum(p.amount), 0) INTO v_real FROM payments p
  WHERE p.appointment_id = v_a.id AND p.payment_type = 'deposit' AND p.amount > 0 AND p.status = 'paid'
    AND p.provider_payment_id LIKE 'PAYTR-%';

  -- Salon collections recorded by the business (active ones), each with its active refunds.
  SELECT coalesce(sum(c.amount), 0), coalesce(sum(rf.amount), 0),
         coalesce(sum(c.amount - rf.amount) FILTER (WHERE c.retained_at IS NULL), 0),
         coalesce(bool_or(c.closes_due), false), coalesce(bool_or(c.retained_at IS NOT NULL), false),
         coalesce(jsonb_agg(jsonb_build_object(
           'id', c.id, 'amount', c.amount, 'method', c.method, 'entry_date', c.entry_date,
           'refunded', rf.amount, 'voidable', rf.amount = 0,
           'closes_due', c.closes_due, 'retained', c.retained_at IS NOT NULL)
         ORDER BY c.entry_date, c.created_at, c.id), '[]'::jsonb)
  INTO v_gross, v_ref, v_owed_back, v_closed, v_retained, v_list
  FROM business_ledger_entries c
  CROSS JOIN LATERAL (
    SELECT coalesce(sum(r.amount), 0)::numeric(12,2) AS amount FROM business_ledger_entries r
    WHERE r.related_entry_id = c.id AND r.kind = 'refund' AND r.voided_at IS NULL
  ) rf
  WHERE c.appointment_id = v_a.id AND c.kind = 'collection' AND c.voided_at IS NULL;
  v_net := v_gross - v_ref;
  v_price_due := greatest(v_a.total_price - v_real, 0);
  -- Open at the salon only for a confirmed or completed visit (a no-show owes nothing unless the salon records a
  -- fee), unless a collection closed the bill. Refunds are not added back: what was collected once is not owed again.
  v_due := CASE WHEN v_a.status IN ('confirmed', 'completed') AND NOT v_closed THEN greatest(v_price_due - v_gross, 0) ELSE 0 END;

  IF v_a.status IN ('cancelled', 'rejected') THEN
    -- Owed back: what was collected and neither refunded nor kept by the business (retained).
    v_status := CASE WHEN v_owed_back > 0 THEN 'refund_open' WHEN v_retained THEN 'retained'
                     WHEN v_gross > 0 THEN 'refunded' ELSE 'not_due' END;
  ELSIF v_gross > 0 THEN
    v_status := CASE WHEN v_ref > 0 THEN CASE WHEN v_net = 0 THEN 'refunded' ELSE 'partly_refunded' END
                     WHEN v_closed OR v_a.status = 'no_show' OR v_gross >= v_price_due THEN 'paid'
                     ELSE 'partly_paid' END;
  ELSIF v_price_due = 0 AND v_real > 0 THEN
    v_status := 'covered_online';
  ELSIF v_price_due > 0 AND (v_a.status = 'completed' OR (v_a.status = 'confirmed' AND v_a.ends_at <= now())) THEN
    -- Visits that took place before collections were tracked (and were booked before that) are "Kayıt yok".
    v_status := CASE WHEN v_a.starts_at < v_since AND v_a.created_at < v_since THEN 'not_tracked' ELSE 'awaiting' END;
  ELSE
    v_status := 'not_due';
  END IF;

  SELECT c.method, c.entry_date INTO v_last_method, v_last_on
  FROM business_ledger_entries c
  WHERE c.appointment_id = v_a.id AND c.kind = 'collection' AND c.voided_at IS NULL
  ORDER BY c.entry_date DESC, c.created_at DESC, c.id DESC LIMIT 1;

  RETURN jsonb_build_object(
    'deposit_amount', coalesce(v_pay.amount, 0),
    'deposit_amount_real', v_real,
    'deposit_state', v_state,
    'deposit_transferred_on', v_transferred_on,
    'deposit_payment_id', v_pay.id,
    'collected_gross', v_gross,
    'refunded', v_ref,
    'collected_net', v_net,
    'price_due', v_price_due,
    'due_at_business', v_due,
    'collection_status', v_status,
    'last_collection_method', v_last_method,
    'last_collected_on', v_last_on,
    'collections', v_list
  );
END;
$$;

-- Customer display + source + money of one appointment (ApptExtra in src/lib/types.ts).
CREATE OR REPLACE FUNCTION private.appointment_extra(p_appt uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = private, public
AS $$
DECLARE
  v_source text;
  v_c record;
BEGIN
  SELECT a.source INTO v_source FROM appointments a WHERE a.id = p_appt;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT * INTO v_c FROM private.appointment_customer(p_appt);
  RETURN jsonb_build_object(
           'customer_name', v_c.name,
           'customer_phone', v_c.phone,
           'customer_email', v_c.email,
           'is_rango_customer', v_c.is_rango,
           'business_customer_id', v_c.card_id,
           'source', v_source)
         || private.appointment_money(p_appt);
END;
$$;

-- One customer card as shown in the list and the detail (CustomerCard in src/lib/types.ts).
CREATE OR REPLACE FUNCTION private.customer_card_json(p_card uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = private, public
AS $$
DECLARE
  v_c business_customers%ROWTYPE;
  v_d record;
  v_st record;
  v_net numeric(12,2);
BEGIN
  SELECT * INTO v_c FROM business_customers c WHERE c.id = p_card;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT * INTO v_d FROM private.business_customer_display(p_card);
  -- A visit: completed, or confirmed and started.
  SELECT
    count(*) FILTER (WHERE a.status = 'completed' OR (a.status = 'confirmed' AND a.starts_at <= now())) AS visits,
    count(*) FILTER (WHERE (a.status = 'completed' OR (a.status = 'confirmed' AND a.starts_at <= now())) AND a.source = 'rango') AS rango_visits,
    count(*) FILTER (WHERE (a.status = 'completed' OR (a.status = 'confirmed' AND a.starts_at <= now())) AND a.source = 'business') AS business_visits,
    count(*) FILTER (WHERE a.status = 'no_show') AS no_shows,
    max(a.starts_at) FILTER (WHERE a.status = 'completed' OR (a.status = 'confirmed' AND a.starts_at <= now())) AS last_visit,
    min(a.starts_at) FILTER (WHERE a.status IN ('pending_approval', 'confirmed') AND a.starts_at > now()) AS next_visit
  INTO v_st
  FROM appointments a
  WHERE a.business_customer_id = v_c.id AND a.business_id = v_c.business_id;
  SELECT coalesce(sum(CASE WHEN e.kind = 'collection' THEN e.amount ELSE -e.amount END), 0) INTO v_net
  FROM appointments a JOIN business_ledger_entries e ON e.appointment_id = a.id
  WHERE a.business_customer_id = v_c.id AND a.business_id = v_c.business_id
    AND e.business_id = v_c.business_id AND e.kind IN ('collection', 'refund') AND e.voided_at IS NULL;

  RETURN jsonb_build_object(
    'id', v_c.id, 'name', v_d.name, 'phone', v_d.phone, 'email', v_d.email, 'phone_key', v_d.phone_key,
    'is_rango', v_d.is_rango, 'profile_visible', v_d.profile_visible, 'note', v_c.note,
    'visits', v_st.visits, 'rango_visits', v_st.rango_visits, 'business_visits', v_st.business_visits,
    'no_shows', v_st.no_shows, 'last_visit', v_st.last_visit, 'next_visit', v_st.next_visit,
    'collected', v_net, 'created_at', v_c.created_at, 'erased', v_c.erased_at IS NOT NULL,
    -- The business's own name/phone for the card (for a Rango card: its fallback when the profile is hidden).
    'own_name', v_c.full_name, 'own_phone', v_c.phone);
END;
$$;

REVOKE EXECUTE ON FUNCTION private.appointment_money(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION private.appointment_extra(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION private.customer_card_json(uuid) FROM PUBLIC, anon, authenticated;

-- ===========================================================================
-- 3. Owner RPCs
-- ===========================================================================

-- Money received at the salon for an appointment (several per appointment are allowed: split payments,
-- the rest paid later). Above the open amount only with p_allow_over (the UI confirms first). p_closes_due: this
-- payment settles the bill and the rest is waived (discount), so nothing stays "Ödeme bekliyor". A no-show owes
-- nothing, so a no-show fee is recorded with p_allow_over.
DROP FUNCTION IF EXISTS public.business_record_collection(uuid, numeric, text, uuid, date, boolean);
DROP FUNCTION IF EXISTS private.business_record_collection(uuid, numeric, text, uuid, date, boolean);
CREATE OR REPLACE FUNCTION private.business_record_collection(p_appointment uuid, p_amount numeric, p_method text,
  p_request_key uuid, p_date date DEFAULT NULL, p_allow_over boolean DEFAULT false, p_closes_due boolean DEFAULT false)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = private, public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_a appointments%ROWTYPE;
  v_today date := private.ist_date(now());
  v_date date := coalesce(p_date, private.ist_date(now()));
  v_amount numeric(12,2) := round(p_amount, 2);
  v_hash text;
  v_id uuid;
  v_due numeric(12,2);
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'VEYRA_AUTH_REQUIRED'; END IF;
  PERFORM private.assert_active_member();
  IF p_appointment IS NULL OR p_request_key IS NULL THEN RAISE EXCEPTION 'VEYRA_INVALID_INPUT'; END IF;
  -- The open amount is computed under this lock: concurrent collections of one appointment run one after another.
  SELECT * INTO v_a FROM appointments WHERE id = p_appointment FOR UPDATE;
  IF NOT FOUND OR NOT private.owns_business(v_a.business_id) THEN RAISE EXCEPTION 'VEYRA_NOT_FOUND'; END IF;

  v_hash := md5(jsonb_build_array('collection', p_appointment, v_amount, p_method, p_date, coalesce(p_allow_over, false),
    coalesce(p_closes_due, false))::text);
  v_id := private.claim_request_key(v_a.business_id, p_request_key, 'collection', v_hash);
  IF v_id IS NOT NULL THEN RETURN v_id; END IF;

  IF v_a.status NOT IN ('confirmed', 'completed', 'no_show') THEN RAISE EXCEPTION 'VEYRA_INVALID_STATE'; END IF;
  IF v_amount IS NULL OR v_amount <= 0 OR v_amount > 1000000 THEN RAISE EXCEPTION 'VEYRA_INVALID_INPUT'; END IF;
  IF p_method IS NULL OR p_method NOT IN ('cash', 'card', 'bank_transfer', 'other') THEN RAISE EXCEPTION 'VEYRA_INVALID_INPUT'; END IF;
  IF v_date < v_today - 370 OR v_date > v_today
     OR v_date < least(private.ist_date(v_a.created_at), private.ist_date(v_a.starts_at)) THEN
    RAISE EXCEPTION 'VEYRA_INVALID_INPUT';
  END IF;

  v_due := (private.appointment_money(v_a.id) ->> 'due_at_business')::numeric;
  IF v_amount > v_due AND NOT coalesce(p_allow_over, false) THEN RAISE EXCEPTION 'VEYRA_AMOUNT_ABOVE_DUE'; END IF;

  INSERT INTO business_ledger_entries (business_id, kind, appointment_id, amount, method, entry_date, description, created_by,
    closes_due)
  VALUES (v_a.business_id, 'collection', v_a.id, v_amount, p_method, v_date, '', v_uid, coalesce(p_closes_due, false))
  RETURNING id INTO v_id;

  PERFORM private.store_request_key(v_a.business_id, p_request_key, 'collection', v_hash, v_id);
  RETURN v_id;
END;
$$;

-- "Ücret iade edilmeyecek": after a cancellation (or rejection) the business keeps this collection, e.g. as a
-- cancellation fee, so it is not "İadesi kaydedilmemiş" any more. p_note is shown with the collection. Idempotent.
CREATE OR REPLACE FUNCTION private.business_retain_collection(p_collection uuid, p_note text DEFAULT '')
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = private, public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_note text := btrim(coalesce(p_note, ''));
  v_c business_ledger_entries%ROWTYPE;
  v_status text;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'VEYRA_AUTH_REQUIRED'; END IF;
  PERFORM private.assert_active_member();
  IF p_collection IS NULL OR char_length(v_note) > 200 THEN RAISE EXCEPTION 'VEYRA_INVALID_INPUT'; END IF;
  SELECT * INTO v_c FROM business_ledger_entries WHERE id = p_collection FOR UPDATE;
  IF NOT FOUND OR NOT private.owns_business(v_c.business_id) THEN RAISE EXCEPTION 'VEYRA_NOT_FOUND'; END IF;
  IF v_c.kind <> 'collection' THEN RAISE EXCEPTION 'VEYRA_INVALID_INPUT'; END IF;
  IF v_c.retained_at IS NOT NULL THEN RETURN; END IF;
  IF v_c.voided_at IS NOT NULL THEN RAISE EXCEPTION 'VEYRA_INVALID_STATE'; END IF;
  SELECT a.status INTO v_status FROM appointments a WHERE a.id = v_c.appointment_id;
  IF v_status IS NULL OR v_status NOT IN ('cancelled', 'rejected') THEN RAISE EXCEPTION 'VEYRA_INVALID_STATE'; END IF;
  UPDATE business_ledger_entries SET retained_at = now(), description = v_note WHERE id = v_c.id;
END;
$$;

-- Money the business paid back for one collection (partly or fully).
CREATE OR REPLACE FUNCTION private.business_record_refund(p_collection uuid, p_amount numeric, p_method text,
  p_request_key uuid, p_date date DEFAULT NULL, p_note text DEFAULT '')
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = private, public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_c business_ledger_entries%ROWTYPE;
  v_today date := private.ist_date(now());
  v_date date := coalesce(p_date, private.ist_date(now()));
  v_amount numeric(12,2) := round(p_amount, 2);
  v_note text := btrim(coalesce(p_note, ''));
  v_refunded numeric(12,2);
  v_hash text;
  v_id uuid;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'VEYRA_AUTH_REQUIRED'; END IF;
  PERFORM private.assert_active_member();
  IF p_collection IS NULL OR p_request_key IS NULL THEN RAISE EXCEPTION 'VEYRA_INVALID_INPUT'; END IF;
  SELECT * INTO v_c FROM business_ledger_entries WHERE id = p_collection FOR UPDATE;
  IF NOT FOUND OR NOT private.owns_business(v_c.business_id) THEN RAISE EXCEPTION 'VEYRA_NOT_FOUND'; END IF;

  v_hash := md5(jsonb_build_array('refund', p_collection, v_amount, p_method, p_date, v_note)::text);
  v_id := private.claim_request_key(v_c.business_id, p_request_key, 'refund', v_hash);
  IF v_id IS NOT NULL THEN RETURN v_id; END IF;

  -- Re-checked under the lock: a concurrent void of the collection either ran before (refused here) or waits.
  IF v_c.kind <> 'collection' THEN RAISE EXCEPTION 'VEYRA_INVALID_INPUT'; END IF;
  IF v_c.voided_at IS NOT NULL THEN RAISE EXCEPTION 'VEYRA_INVALID_STATE'; END IF;
  IF v_amount IS NULL OR v_amount <= 0 OR v_amount > 1000000 THEN RAISE EXCEPTION 'VEYRA_INVALID_INPUT'; END IF;
  IF p_method IS NULL OR p_method NOT IN ('cash', 'card', 'bank_transfer', 'other') THEN RAISE EXCEPTION 'VEYRA_INVALID_INPUT'; END IF;
  IF char_length(v_note) > 200 THEN RAISE EXCEPTION 'VEYRA_INVALID_INPUT'; END IF;
  IF v_date < v_c.entry_date OR v_date > v_today THEN RAISE EXCEPTION 'VEYRA_INVALID_INPUT'; END IF;

  SELECT coalesce(sum(r.amount), 0) INTO v_refunded FROM business_ledger_entries r
  WHERE r.related_entry_id = v_c.id AND r.kind = 'refund' AND r.voided_at IS NULL;
  IF v_amount > v_c.amount - v_refunded THEN RAISE EXCEPTION 'VEYRA_REFUND_TOO_MUCH'; END IF;

  INSERT INTO business_ledger_entries (business_id, kind, appointment_id, related_entry_id, amount, method, entry_date,
    description, created_by)
  VALUES (v_c.business_id, 'refund', v_c.appointment_id, v_c.id, v_amount, p_method, v_date, v_note, v_uid)
  RETURNING id INTO v_id;

  PERFORM private.store_request_key(v_c.business_id, p_request_key, 'refund', v_hash, v_id);
  RETURN v_id;
END;
$$;

-- A general business expense (rent, salaries, supplies ...). Never assigned to a channel.
CREATE OR REPLACE FUNCTION private.business_add_expense(p_business uuid, p_amount numeric, p_date date, p_category text,
  p_request_key uuid, p_description text DEFAULT '')
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = private, public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_today date := private.ist_date(now());
  v_amount numeric(12,2) := round(p_amount, 2);
  v_text text := btrim(coalesce(p_description, ''));
  v_hash text;
  v_id uuid;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'VEYRA_AUTH_REQUIRED'; END IF;
  PERFORM private.assert_active_member();
  IF p_business IS NULL OR NOT private.owns_business(p_business) THEN RAISE EXCEPTION 'VEYRA_NOT_FOUND'; END IF;
  IF p_request_key IS NULL THEN RAISE EXCEPTION 'VEYRA_INVALID_INPUT'; END IF;

  v_hash := md5(jsonb_build_array('expense', p_business, v_amount, p_date, p_category, v_text)::text);
  v_id := private.claim_request_key(p_business, p_request_key, 'expense', v_hash);
  IF v_id IS NOT NULL THEN RETURN v_id; END IF;

  IF v_amount IS NULL OR v_amount <= 0 OR v_amount > 1000000 THEN RAISE EXCEPTION 'VEYRA_INVALID_INPUT'; END IF;
  IF p_category IS NULL OR p_category NOT IN ('rent', 'salary', 'supplies', 'other') THEN RAISE EXCEPTION 'VEYRA_INVALID_INPUT'; END IF;
  IF p_date IS NULL OR p_date < v_today - 370 OR p_date > v_today THEN RAISE EXCEPTION 'VEYRA_INVALID_INPUT'; END IF;
  IF char_length(v_text) > 200 THEN RAISE EXCEPTION 'VEYRA_INVALID_INPUT'; END IF;

  INSERT INTO business_ledger_entries (business_id, kind, amount, category, entry_date, description, created_by)
  VALUES (p_business, 'expense', v_amount, p_category, p_date, v_text, v_uid)
  RETURNING id INTO v_id;

  PERFORM private.store_request_key(p_business, p_request_key, 'expense', v_hash, v_id);
  RETURN v_id;
END;
$$;

-- "Sil": the entry stays, marked voided (not summed). Idempotent. Lock order: parent collection, then refund.
CREATE OR REPLACE FUNCTION private.business_void_ledger_entry(p_entry uuid, p_reason text DEFAULT '')
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = private, public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_business uuid;
  v_kind text;
  v_parent uuid;
  v_e business_ledger_entries%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'VEYRA_AUTH_REQUIRED'; END IF;
  PERFORM private.assert_active_member();
  IF p_entry IS NULL THEN RAISE EXCEPTION 'VEYRA_INVALID_INPUT'; END IF;
  SELECT e.business_id, e.kind, e.related_entry_id INTO v_business, v_kind, v_parent
  FROM business_ledger_entries e WHERE e.id = p_entry;
  IF NOT FOUND OR NOT private.owns_business(v_business) THEN RAISE EXCEPTION 'VEYRA_NOT_FOUND'; END IF;
  IF char_length(coalesce(v_reason, '')) > 200 THEN RAISE EXCEPTION 'VEYRA_INVALID_INPUT'; END IF;

  IF v_kind = 'refund' THEN
    PERFORM 1 FROM business_ledger_entries e WHERE e.id = v_parent FOR UPDATE;
  END IF;
  SELECT * INTO v_e FROM business_ledger_entries e WHERE e.id = p_entry FOR UPDATE;
  IF v_e.voided_at IS NOT NULL THEN RETURN; END IF;
  IF v_e.kind = 'collection' AND EXISTS (
       SELECT 1 FROM business_ledger_entries r WHERE r.related_entry_id = v_e.id AND r.kind = 'refund' AND r.voided_at IS NULL) THEN
    RAISE EXCEPTION 'VEYRA_HAS_REFUNDS';
  END IF;
  UPDATE business_ledger_entries SET voided_at = now(), voided_by = v_uid, void_reason = v_reason WHERE id = v_e.id;
END;
$$;

-- Customer display and money state per appointment, keyed by id (only this business's ids; at most 2000).
-- jit off in the readers that call a function per row: inflated estimates otherwise make every call pay for JIT.
CREATE OR REPLACE FUNCTION private.business_appointment_extras(p_business uuid, p_ids uuid[])
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = private, public
SET jit = off
AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'VEYRA_AUTH_REQUIRED'; END IF;
  PERFORM private.assert_active_member();
  IF p_business IS NULL OR NOT private.owns_business(p_business) THEN RAISE EXCEPTION 'VEYRA_NOT_FOUND'; END IF;
  IF coalesce(cardinality(p_ids), 0) = 0 THEN RETURN '{}'::jsonb; END IF;
  IF cardinality(p_ids) > 2000 THEN RAISE EXCEPTION 'VEYRA_INVALID_INPUT'; END IF;
  RETURN coalesce((
    SELECT jsonb_object_agg(a.id, private.appointment_extra(a.id))
    FROM appointments a
    WHERE a.id = ANY (p_ids) AND a.business_id = p_business
  ), '{}'::jsonb);
END;
$$;

-- Customer cards of the business (listable ones; at most 5000), most recent visit first.
CREATE OR REPLACE FUNCTION private.business_customer_list(p_business uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = private, public
SET jit = off
AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'VEYRA_AUTH_REQUIRED'; END IF;
  PERFORM private.assert_active_member();
  IF p_business IS NULL OR NOT private.owns_business(p_business) THEN RAISE EXCEPTION 'VEYRA_NOT_FOUND'; END IF;
  RETURN coalesce((
    SELECT jsonb_agg(x.card ORDER BY x.sort_at DESC, x.id)
    FROM (
      SELECT c.id, j.card, coalesce((j.card ->> 'last_visit')::timestamptz, c.created_at) AS sort_at
      FROM business_customers c
      CROSS JOIN LATERAL private.business_customer_display(c.id) d
      CROSS JOIN LATERAL (SELECT private.customer_card_json(c.id) AS card) j
      WHERE c.business_id = p_business AND d.listable
      ORDER BY sort_at DESC, c.id
      LIMIT 5000
    ) x
  ), '[]'::jsonb);
END;
$$;

-- One card: the card, other cards with the same phone (never merged), and its appointments (newest first).
CREATE OR REPLACE FUNCTION private.business_customer_detail(p_customer uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = private, public
SET jit = off
AS $$
DECLARE
  v_card business_customers%ROWTYPE;
  v_key text;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'VEYRA_AUTH_REQUIRED'; END IF;
  PERFORM private.assert_active_member();
  IF p_customer IS NULL THEN RAISE EXCEPTION 'VEYRA_INVALID_INPUT'; END IF;
  SELECT * INTO v_card FROM business_customers c WHERE c.id = p_customer;
  IF NOT FOUND OR NOT private.owns_business(v_card.business_id)
     OR NOT coalesce((SELECT d.listable FROM private.business_customer_display(v_card.id) d), false) THEN
    RAISE EXCEPTION 'VEYRA_NOT_FOUND';
  END IF;
  SELECT d.phone_key INTO v_key FROM private.business_customer_display(v_card.id) d;

  RETURN jsonb_build_object(
    'customer', private.customer_card_json(v_card.id),
    'matches', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', m.id, 'name', d.name, 'phone', d.phone, 'is_rango', d.is_rango) ORDER BY m.created_at)
      FROM business_customers m
      CROSS JOIN LATERAL private.business_customer_display(m.id) d
      WHERE m.id IN (SELECT private.business_cards_with_phone(v_card.business_id, v_key)) AND m.id <> v_card.id
    ), '[]'::jsonb),
    'appointments', coalesce((
      SELECT jsonb_agg(x.item ORDER BY x.starts_at DESC, x.id)
      FROM (
        SELECT a.id, a.starts_at,
          jsonb_build_object(
            'id', a.id, 'booking_code', a.booking_code, 'starts_at', a.starts_at, 'ends_at', a.ends_at,
            'status', a.status, 'service_id', a.service_id, 'service_name', a.service_name,
            'employee_id', a.employee_id, 'employee_name', a.employee_name, 'total_price', a.total_price,
            'duration_minutes', a.duration_minutes, 'source', a.source)
          || private.appointment_extra(a.id) AS item
        FROM appointments a
        WHERE a.business_customer_id = v_card.id AND a.business_id = v_card.business_id
        ORDER BY a.starts_at DESC, a.id
        LIMIT 300
      ) x
    ), '[]'::jsonb)
  );
END;
$$;

-- "Müşteri kaydını sil": what the business wrote about this customer goes; the row stays so appointments and
-- the ledger stay intact. Ownership is enough (also a card that is no longer listed: its note must still be
-- erasable). Idempotent.
CREATE OR REPLACE FUNCTION private.business_erase_customer(p_customer uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = private, public
AS $$
DECLARE
  v_card business_customers%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'VEYRA_AUTH_REQUIRED'; END IF;
  PERFORM private.assert_active_member();
  IF p_customer IS NULL THEN RAISE EXCEPTION 'VEYRA_INVALID_INPUT'; END IF;
  SELECT * INTO v_card FROM business_customers c WHERE c.id = p_customer FOR UPDATE;
  IF NOT FOUND OR NOT private.owns_business(v_card.business_id) THEN RAISE EXCEPTION 'VEYRA_NOT_FOUND'; END IF;
  IF v_card.erased_at IS NOT NULL THEN RETURN; END IF;

  -- A card the business entered itself is closed for good. A Rango card stays usable (the customer may book
  -- again through Rango): only the business's own data on it is removed.
  UPDATE business_customers SET
    full_name = CASE WHEN profile_id IS NULL THEN 'Silinmiş müşteri' ELSE NULL END,
    phone = NULL, phone_key = NULL, note = '',
    erased_at = CASE WHEN profile_id IS NULL THEN now() ELSE NULL END, updated_at = now()
  WHERE id = v_card.id;
  -- The business's own texts on the appointments it entered for this customer (a Rango booking's cancellation
  -- reason stays: its customer sees it), and every ledger text (descriptions, void reasons) on the card's
  -- appointments.
  UPDATE appointments SET customer_note = '', cancellation_reason = NULL
  WHERE business_customer_id = v_card.id AND business_id = v_card.business_id AND source = 'business'
    AND (customer_note <> '' OR cancellation_reason IS NOT NULL);
  UPDATE business_ledger_entries e SET description = '', void_reason = NULL
  FROM appointments a
  WHERE a.id = e.appointment_id AND a.business_customer_id = v_card.id AND a.business_id = v_card.business_id
    AND e.business_id = v_card.business_id AND (e.description <> '' OR e.void_reason IS NOT NULL);
END;
$$;

-- Gelir & Gider for an Istanbul date range: cash movements of the period, open balances. p_summary_only: the same
-- summary with empty cash and pending lists (Bugün).
DROP FUNCTION IF EXISTS public.business_ledger(uuid, date, date);
DROP FUNCTION IF EXISTS private.business_ledger(uuid, date, date);
CREATE OR REPLACE FUNCTION private.business_ledger(p_business uuid, p_from date, p_to date, p_summary_only boolean DEFAULT false)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = private, public
SET jit = off
AS $$
DECLARE
  v_since timestamptz;
  v_summary_only boolean := coalesce(p_summary_only, false);
  v_from_ts timestamptz;
  v_to_ts timestamptz;
  v_business_collected numeric(12,2);
  v_rango_in_salon numeric(12,2);
  v_unknown_collected numeric(12,2);
  v_transfers numeric(12,2);
  v_deductions numeric(12,2);
  v_expenses numeric(12,2);
  v_test numeric(12,2);
  v_cash jsonb := '[]'::jsonb;
  v_pending jsonb;
  v_open jsonb;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'VEYRA_AUTH_REQUIRED'; END IF;
  PERFORM private.assert_active_member();
  IF p_business IS NULL OR NOT private.owns_business(p_business) THEN RAISE EXCEPTION 'VEYRA_NOT_FOUND'; END IF;
  IF p_from IS NULL OR p_to IS NULL OR p_from > p_to OR p_to - p_from > 400 THEN RAISE EXCEPTION 'VEYRA_INVALID_INPUT'; END IF;
  SELECT s.tracking_since INTO v_since FROM ledger_settings s WHERE s.id = 1;
  -- Istanbul days as instants: ist_date(t) BETWEEN p_from AND p_to  <=>  v_from_ts <= t < v_to_ts.
  v_from_ts := p_from::timestamp AT TIME ZONE 'Europe/Istanbul';
  v_to_ts := (p_to + 1)::timestamp AT TIME ZONE 'Europe/Istanbul';

  -- Salon money of the period per channel (the appointment's source), refunds on their own date.
  SELECT
    coalesce(sum(CASE WHEN e.kind = 'collection' THEN e.amount ELSE -e.amount END) FILTER (WHERE a.source = 'business'), 0),
    coalesce(sum(CASE WHEN e.kind = 'collection' THEN e.amount ELSE -e.amount END) FILTER (WHERE a.source = 'rango'), 0),
    coalesce(sum(CASE WHEN e.kind = 'collection' THEN e.amount ELSE -e.amount END) FILTER (WHERE a.source = 'unknown'), 0)
  INTO v_business_collected, v_rango_in_salon, v_unknown_collected
  FROM business_ledger_entries e JOIN appointments a ON a.id = e.appointment_id
  WHERE e.business_id = p_business AND e.kind IN ('collection', 'refund') AND e.voided_at IS NULL
    AND e.entry_date BETWEEN p_from AND p_to;

  SELECT coalesce(sum(i.amount), 0) INTO v_transfers
  FROM business_payout_items i JOIN business_payouts po ON po.id = i.payout_id
  WHERE po.business_id = p_business AND po.voided_at IS NULL AND NOT i.voided AND po.transferred_on BETWEEN p_from AND p_to;
  SELECT coalesce(sum(d.amount), 0) INTO v_deductions
  FROM business_payout_deductions d JOIN business_payouts po ON po.id = d.payout_id
  WHERE po.business_id = p_business AND po.voided_at IS NULL AND NOT d.voided AND po.transferred_on BETWEEN p_from AND p_to;

  SELECT coalesce(sum(e.amount), 0) INTO v_expenses FROM business_ledger_entries e
  WHERE e.business_id = p_business AND e.kind = 'expense' AND e.voided_at IS NULL AND e.entry_date BETWEEN p_from AND p_to;

  -- Deposits paid in test mode moved no money: shown as a note only (amount).
  SELECT coalesce(sum(p.amount), 0) INTO v_test FROM payments p
  WHERE p.business_id = p_business AND p.payment_type = 'deposit' AND p.amount > 0
    AND p.status IN ('paid', 'refund_pending', 'refunded') AND coalesce(p.provider_payment_id, '') NOT LIKE 'PAYTR-%'
    AND p.paid_at >= v_from_ts AND p.paid_at < v_to_ts;

  -- Cash movements of the period (voided rows included, marked, not summed).
  IF NOT v_summary_only THEN
    SELECT coalesce(jsonb_agg(r.item ORDER BY r.d DESC, r.created_at DESC, r.id), '[]'::jsonb) INTO v_cash
    FROM (
      SELECT e.id, e.entry_date AS d, e.created_at, jsonb_build_object(
          'id', e.id, 'kind', e.kind, 'date', e.entry_date,
          'description', CASE
            WHEN e.kind = 'expense' THEN coalesce(nullif(e.description, ''),
              CASE e.category WHEN 'rent' THEN 'Kira' WHEN 'salary' THEN 'Maaş' WHEN 'supplies' THEN 'Malzeme' ELSE 'Diğer' END)
            -- A collection has a text only when the business kept it after a cancellation (its note).
            ELSE a.service_name || ' · ' || ac.name || CASE WHEN e.description <> '' THEN ' · ' || e.description ELSE '' END
            END,
          'source', a.source,
          'amount', CASE WHEN e.kind = 'collection' THEN e.amount ELSE -e.amount END,
          'status', CASE WHEN e.voided_at IS NOT NULL THEN 'voided'
                         WHEN e.kind = 'collection' THEN 'collected'
                         WHEN e.kind = 'refund' THEN 'refunded'
                         ELSE 'paid_expense' END,
          'appointment_id', e.appointment_id, 'method', e.method, 'category', e.category,
          'voidable', e.voided_at IS NULL AND NOT (e.kind = 'collection' AND EXISTS (
              SELECT 1 FROM business_ledger_entries rr WHERE rr.related_entry_id = e.id AND rr.kind = 'refund' AND rr.voided_at IS NULL)),
          'voided', e.voided_at IS NOT NULL, 'voided_at', e.voided_at) AS item
      FROM business_ledger_entries e
      LEFT JOIN appointments a ON a.id = e.appointment_id
      LEFT JOIN LATERAL private.appointment_customer(a.id) ac ON true
      WHERE e.business_id = p_business AND e.entry_date BETWEEN p_from AND p_to
      UNION ALL
      SELECT po.id, po.transferred_on, po.created_at, jsonb_build_object(
          'id', po.id, 'kind', 'transfer', 'date', po.transferred_on,
          'description', 'Rango aktarımı · ' || it.n || ' randevu' || CASE WHEN po.reference <> '' THEN ' · ' || po.reference ELSE '' END,
          'source', 'rango',
          'amount', CASE WHEN po.voided_at IS NULL THEN it.active ELSE po.gross_amount END,
          'status', CASE WHEN po.voided_at IS NULL THEN 'transferred' ELSE 'voided' END,
          'appointment_id', NULL, 'method', NULL, 'category', NULL,
          'voidable', false, 'voided', po.voided_at IS NOT NULL, 'voided_at', po.voided_at)
      FROM business_payouts po
      CROSS JOIN LATERAL (
        SELECT count(*) AS n, coalesce(sum(i.amount) FILTER (WHERE NOT i.voided), 0) AS active
        FROM business_payout_items i WHERE i.payout_id = po.id
      ) it
      WHERE po.business_id = p_business AND po.transferred_on BETWEEN p_from AND p_to
      UNION ALL
      SELECT d.id, po.transferred_on, po.created_at, jsonb_build_object(
          'id', d.id, 'kind', 'deduction', 'date', po.transferred_on,
          'description', CASE d.kind WHEN 'commission' THEN 'Rango kesintisi: komisyon'
                                     WHEN 'provider_fee' THEN 'Rango kesintisi: PayTR'
                                     ELSE 'Rango kesintisi: diğer' END
                         || CASE WHEN d.note <> '' THEN ' · ' || d.note ELSE '' END,
          'source', 'rango',
          'amount', -d.amount,
          'status', CASE WHEN po.voided_at IS NULL AND NOT d.voided THEN 'deducted' ELSE 'voided' END,
          'appointment_id', NULL, 'method', NULL, 'category', NULL,
          'voidable', false, 'voided', po.voided_at IS NOT NULL OR d.voided, 'voided_at', po.voided_at)
      FROM business_payout_deductions d JOIN business_payouts po ON po.id = d.payout_id
      WHERE po.business_id = p_business AND po.transferred_on BETWEEN p_from AND p_to
    ) r;
  END IF;

  -- Open items (balances now):
  --  * awaiting: what customers still owe the salon for visits that took place (completed, or confirmed and
  --    ended) since tracking started, up to p_to: due = price - real deposit - active collections, 0 when a
  --    collection closed the bill (the due_at_business rule of appointment_money, computed set-based). Totals are
  --    exact; the list has every row of the period plus the newest 100 earlier ones.
  --  * refund_open: cancelled/rejected visits with collected money neither refunded nor kept (retained).
  --  * deposits Rango holds: pending_transfer (eligible), after_appointment, deposit_refund_pending, needs_review
  --    (Rango reviews it) and legacy_deposit (paid before transfers were tracked; Rango reconciles it).
  WITH dep_real AS (
    SELECT p.appointment_id, sum(p.amount) AS amount
    FROM payments p
    WHERE p.business_id = p_business AND p.payment_type = 'deposit' AND p.amount > 0 AND p.status = 'paid'
      AND p.provider_payment_id LIKE 'PAYTR-%'
    GROUP BY p.appointment_id
  ), col AS (
    SELECT e.appointment_id, sum(e.amount) AS gross, bool_or(e.closes_due) AS closed
    FROM business_ledger_entries e
    WHERE e.business_id = p_business AND e.kind = 'collection' AND e.voided_at IS NULL
    GROUP BY e.appointment_id
  ), aw AS MATERIALIZED (
    SELECT q.* FROM (
      SELECT a.id, a.starts_at, a.source, a.service_name, coalesce(c.gross, 0) > 0 AS some_paid,
             greatest(greatest(a.total_price - coalesce(r.amount, 0), 0) - coalesce(c.gross, 0), 0) AS due
      FROM appointments a
      LEFT JOIN dep_real r ON r.appointment_id = a.id
      LEFT JOIN col c ON c.appointment_id = a.id
      WHERE a.business_id = p_business
        AND (a.status = 'completed' OR (a.status = 'confirmed' AND a.ends_at <= now()))
        AND (a.starts_at >= v_since OR a.created_at >= v_since)
        AND a.starts_at < v_to_ts
        AND NOT coalesce(c.closed, false)
    ) q
    WHERE q.due > 0
  ), ro AS MATERIALIZED (
    SELECT a.id, a.starts_at, a.source, a.service_name, sum(c.amount - coalesce(rf.amount, 0)) AS amount
    FROM business_ledger_entries c
    JOIN appointments a ON a.id = c.appointment_id
    LEFT JOIN LATERAL (
      SELECT sum(r.amount) AS amount FROM business_ledger_entries r
      WHERE r.related_entry_id = c.id AND r.kind = 'refund' AND r.voided_at IS NULL
    ) rf ON true
    WHERE c.business_id = p_business AND c.kind = 'collection' AND c.voided_at IS NULL AND c.retained_at IS NULL
      AND a.status IN ('cancelled', 'rejected')
    GROUP BY a.id, a.starts_at, a.source, a.service_name
    HAVING sum(c.amount - coalesce(rf.amount, 0)) > 0
  ), dep AS MATERIALIZED (
    SELECT q.id, q.starts_at, q.source, q.service_name, q.money ->> 'deposit_state' AS state,
           (q.money ->> 'deposit_payment_id')::uuid AS payment_id,
           CASE WHEN q.money ->> 'deposit_state' = 'refund_pending' THEN (q.money ->> 'deposit_amount')::numeric
                ELSE (q.money ->> 'deposit_amount_real')::numeric END AS amount
    FROM (
      SELECT a.id, a.starts_at, a.source, a.service_name, private.appointment_money(a.id) AS money
      FROM appointments a
      WHERE a.id IN (
        SELECT p.appointment_id FROM payments p
        WHERE p.business_id = p_business AND p.payment_type = 'deposit' AND p.amount > 0
          AND p.status IN ('paid', 'refund_pending') AND p.provider_payment_id LIKE 'PAYTR-%'
          AND NOT EXISTS (SELECT 1 FROM business_payout_items i WHERE i.payment_id = p.id AND NOT i.voided))
    ) q
    WHERE q.money ->> 'deposit_state' IN ('eligible', 'after_appointment', 'refund_pending', 'needs_review', 'legacy')
  )
  SELECT
    (SELECT jsonb_build_object(
       'awaiting_count', count(*) FILTER (WHERE aw.starts_at >= v_from_ts),
       'awaiting_amount', coalesce(sum(aw.due) FILTER (WHERE aw.starts_at >= v_from_ts), 0),
       'awaiting_older_count', count(*) FILTER (WHERE aw.starts_at < v_from_ts),
       'awaiting_older_amount', coalesce(sum(aw.due) FILTER (WHERE aw.starts_at < v_from_ts), 0)) FROM aw)
    || (SELECT jsonb_build_object('refund_open_count', count(*), 'refund_open_amount', coalesce(sum(ro.amount), 0)) FROM ro)
    || (SELECT jsonb_build_object(
          'pending_transfer_count', count(*) FILTER (WHERE dep.state = 'eligible'),
          'pending_transfer_amount', coalesce(sum(dep.amount) FILTER (WHERE dep.state = 'eligible'), 0),
          'after_appointment_count', count(*) FILTER (WHERE dep.state = 'after_appointment'),
          'after_appointment_amount', coalesce(sum(dep.amount) FILTER (WHERE dep.state = 'after_appointment'), 0),
          'needs_review_count', count(*) FILTER (WHERE dep.state = 'needs_review'),
          'needs_review_amount', coalesce(sum(dep.amount) FILTER (WHERE dep.state = 'needs_review'), 0),
          'legacy_deposit_count', count(*) FILTER (WHERE dep.state = 'legacy'),
          'legacy_deposit_amount', coalesce(sum(dep.amount) FILTER (WHERE dep.state = 'legacy'), 0)) FROM dep),
    CASE WHEN v_summary_only THEN '[]'::jsonb ELSE (
      SELECT coalesce(jsonb_agg(jsonb_build_object(
          'id', r.row_id, 'kind', r.kind, 'date', private.ist_date(r.starts_at),
          'description', r.service_name || ' · ' || ac.name,
          'source', r.source, 'amount', r.amount, 'status', r.status, 'appointment_id', r.appointment_id)
        ORDER BY r.starts_at DESC, r.kind, r.row_id), '[]'::jsonb)
      FROM (
        SELECT aw.id AS row_id, aw.id AS appointment_id, 'awaiting' AS kind, aw.starts_at, aw.source, aw.service_name,
               aw.due AS amount, CASE WHEN aw.some_paid THEN 'partly_paid' ELSE 'awaiting_payment' END AS status
        FROM aw WHERE aw.starts_at >= v_from_ts
        UNION ALL
        (SELECT aw.id, aw.id, 'awaiting', aw.starts_at, aw.source, aw.service_name,
                aw.due, CASE WHEN aw.some_paid THEN 'partly_paid' ELSE 'awaiting_payment' END
         FROM aw WHERE aw.starts_at < v_from_ts ORDER BY aw.starts_at DESC, aw.id LIMIT 100)
        UNION ALL
        SELECT ro.id, ro.id, 'refund_open', ro.starts_at, ro.source, ro.service_name, ro.amount, 'refund_open' FROM ro
        UNION ALL
        SELECT dep.payment_id, dep.id,
               CASE dep.state WHEN 'eligible' THEN 'pending_transfer' WHEN 'refund_pending' THEN 'deposit_refund_pending'
                              WHEN 'legacy' THEN 'legacy_deposit' ELSE dep.state END,
               dep.starts_at, dep.source, dep.service_name, dep.amount,
               CASE dep.state WHEN 'eligible' THEN 'pending_transfer' WHEN 'legacy' THEN 'legacy_deposit' ELSE dep.state END
        FROM dep
      ) r
      CROSS JOIN LATERAL private.appointment_customer(r.appointment_id) ac
    ) END
  INTO v_open, v_pending;

  RETURN jsonb_build_object(
    'from', p_from,
    'to', p_to,
    'tracking_since', v_since,
    'summary', jsonb_build_object(
      'business_collected', v_business_collected,
      'rango_in_salon', v_rango_in_salon,
      'rango_transfers_gross', v_transfers,
      'rango_deductions', v_deductions,
      'rango_collected', v_rango_in_salon + v_transfers - v_deductions,
      'unknown_collected', v_unknown_collected,
      'expenses', v_expenses,
      'net', v_business_collected + v_rango_in_salon + v_transfers - v_deductions + v_unknown_collected - v_expenses,
      'test_deposits_ignored', v_test
    ) || coalesce(v_open, '{}'::jsonb),
    'cash', v_cash,
    'pending', coalesce(v_pending, '[]'::jsonb)
  );
END;
$$;

-- Public wrappers (owner) -----------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.business_record_collection(p_appointment uuid, p_amount numeric, p_method text,
  p_request_key uuid, p_date date DEFAULT NULL, p_allow_over boolean DEFAULT false, p_closes_due boolean DEFAULT false)
RETURNS uuid LANGUAGE sql SECURITY INVOKER SET search_path = ''
AS $$ SELECT private.business_record_collection(p_appointment, p_amount, p_method, p_request_key, p_date, p_allow_over,
  p_closes_due); $$;

CREATE OR REPLACE FUNCTION public.business_retain_collection(p_collection uuid, p_note text DEFAULT '')
RETURNS void LANGUAGE sql SECURITY INVOKER SET search_path = ''
AS $$ SELECT private.business_retain_collection(p_collection, p_note); $$;

CREATE OR REPLACE FUNCTION public.business_record_refund(p_collection uuid, p_amount numeric, p_method text,
  p_request_key uuid, p_date date DEFAULT NULL, p_note text DEFAULT '')
RETURNS uuid LANGUAGE sql SECURITY INVOKER SET search_path = ''
AS $$ SELECT private.business_record_refund(p_collection, p_amount, p_method, p_request_key, p_date, p_note); $$;

CREATE OR REPLACE FUNCTION public.business_add_expense(p_business uuid, p_amount numeric, p_date date, p_category text,
  p_request_key uuid, p_description text DEFAULT '')
RETURNS uuid LANGUAGE sql SECURITY INVOKER SET search_path = ''
AS $$ SELECT private.business_add_expense(p_business, p_amount, p_date, p_category, p_request_key, p_description); $$;

CREATE OR REPLACE FUNCTION public.business_void_ledger_entry(p_entry uuid, p_reason text DEFAULT '')
RETURNS void LANGUAGE sql SECURITY INVOKER SET search_path = ''
AS $$ SELECT private.business_void_ledger_entry(p_entry, p_reason); $$;

CREATE OR REPLACE FUNCTION public.business_appointment_extras(p_business uuid, p_ids uuid[])
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = ''
AS $$ SELECT private.business_appointment_extras(p_business, p_ids); $$;

CREATE OR REPLACE FUNCTION public.business_customer_list(p_business uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = ''
AS $$ SELECT private.business_customer_list(p_business); $$;

CREATE OR REPLACE FUNCTION public.business_customer_detail(p_customer uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = ''
AS $$ SELECT private.business_customer_detail(p_customer); $$;

CREATE OR REPLACE FUNCTION public.business_erase_customer(p_customer uuid)
RETURNS void LANGUAGE sql SECURITY INVOKER SET search_path = ''
AS $$ SELECT private.business_erase_customer(p_customer); $$;

CREATE OR REPLACE FUNCTION public.business_ledger(p_business uuid, p_from date, p_to date, p_summary_only boolean DEFAULT false)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = ''
AS $$ SELECT private.business_ledger(p_business, p_from, p_to, p_summary_only); $$;

-- ===========================================================================
-- 4. Admin RPCs (transfers)
-- ===========================================================================

-- Businesses with deposits Rango can transfer (eligible), deposits an admin must look at (needs_review: kept on a
-- rejected or business/system-cancelled booking; legacy: paid before transfers were tracked, possibly settled
-- outside the system) and commission that can be deducted. total_eligible counts eligible deposits only.
CREATE OR REPLACE FUNCTION private.admin_payout_candidates()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = private, public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'VEYRA_AUTH_REQUIRED'; END IF;
  IF coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) THEN RAISE EXCEPTION 'VEYRA_FORBIDDEN'; END IF;
  PERFORM private.assert_active_member();
  IF NOT private.is_admin() THEN RAISE EXCEPTION 'VEYRA_FORBIDDEN'; END IF;

  RETURN coalesce((
    WITH dep AS (
      SELECT p.id AS payment_id, p.business_id, p.amount, p.paid_at,
             a.id AS appointment_id, a.booking_code, a.service_name, a.starts_at, a.status AS appointment_status,
             private.appointment_money(a.id) ->> 'deposit_state' AS state
      FROM payments p JOIN appointments a ON a.id = p.appointment_id
      WHERE p.payment_type = 'deposit' AND p.amount > 0 AND p.status = 'paid' AND p.provider_payment_id LIKE 'PAYTR-%'
        AND NOT EXISTS (SELECT 1 FROM business_payout_items i WHERE i.payment_id = p.id AND NOT i.voided)
    ), com AS (
      SELECT c.id, c.business_id, c.appointment_id, c.commission_amount, c.status, c.created_at,
             a.booking_code, a.service_name
      FROM commission_records c
      JOIN appointments a ON a.id = c.appointment_id
      WHERE c.status IN ('pending', 'invoiced') AND c.commission_amount > 0
        AND NOT EXISTS (SELECT 1 FROM business_payout_deductions d WHERE d.commission_record_id = c.id AND NOT d.voided)
    ), biz AS (
      SELECT dep.business_id FROM dep WHERE dep.state IN ('eligible', 'needs_review', 'legacy')
      UNION
      SELECT com.business_id FROM com
    )
    SELECT jsonb_agg(jsonb_build_object(
        'business_id', b.id,
        'business_name', b.name,
        'iban_status', pa.status,
        'iban_masked', CASE WHEN pa.iban IS NULL THEN NULL ELSE 'TR** **** … ' || right(pa.iban, 4) END,
        'holder', pa.account_holder,
        'items', coalesce((SELECT jsonb_agg(jsonb_build_object('payment_id', d.payment_id, 'appointment_id', d.appointment_id,
                    'booking_code', d.booking_code, 'service_name', d.service_name, 'starts_at', d.starts_at,
                    'appointment_status', d.appointment_status, 'amount', d.amount, 'paid_at', d.paid_at) ORDER BY d.starts_at)
                  FROM dep d WHERE d.business_id = b.id AND d.state = 'eligible'), '[]'::jsonb),
        'needs_review', coalesce((SELECT jsonb_agg(jsonb_build_object('payment_id', d.payment_id, 'appointment_id', d.appointment_id,
                    'booking_code', d.booking_code, 'service_name', d.service_name, 'starts_at', d.starts_at,
                    'appointment_status', d.appointment_status, 'amount', d.amount, 'paid_at', d.paid_at) ORDER BY d.starts_at)
                  FROM dep d WHERE d.business_id = b.id AND d.state = 'needs_review'), '[]'::jsonb),
        'legacy', coalesce((SELECT jsonb_agg(jsonb_build_object('payment_id', d.payment_id, 'appointment_id', d.appointment_id,
                    'booking_code', d.booking_code, 'service_name', d.service_name, 'starts_at', d.starts_at,
                    'appointment_status', d.appointment_status, 'amount', d.amount, 'paid_at', d.paid_at) ORDER BY d.starts_at)
                  FROM dep d WHERE d.business_id = b.id AND d.state = 'legacy'), '[]'::jsonb),
        'commissions', coalesce((SELECT jsonb_agg(jsonb_build_object('id', c.id, 'appointment_id', c.appointment_id,
                    'commission_amount', c.commission_amount, 'status', c.status, 'created_at', c.created_at,
                    'booking_code', c.booking_code, 'service_name', c.service_name) ORDER BY c.created_at)
                  FROM com c WHERE c.business_id = b.id), '[]'::jsonb),
        'total_eligible', coalesce((SELECT sum(d.amount) FROM dep d WHERE d.business_id = b.id AND d.state = 'eligible'), 0))
      ORDER BY b.name, b.id)
    FROM biz
    JOIN businesses b ON b.id = biz.business_id
    LEFT JOIN business_payout_accounts pa ON pa.business_id = b.id
  ), '[]'::jsonb);
END;
$$;

-- Records a transfer Rango made to the business: the deposits it settled (gross) and what was kept back.
-- Payments in state eligible, needs_review (the admin decided the business keeps it) or legacy (reconciling a
-- deposit settled before tracking, usually backdated) are accepted; a legacy deposit only once its appointment
-- is over (a transferred deposit cannot be refunded, so its booking must not be cancellable any more).
CREATE OR REPLACE FUNCTION private.admin_record_business_payout(p_business uuid, p_payment_ids uuid[], p_transferred_on date,
  p_request_key uuid, p_commission_ids uuid[] DEFAULT '{}', p_other_deduction numeric DEFAULT 0, p_other_note text DEFAULT '',
  p_reference text DEFAULT '', p_note text DEFAULT '')
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = private, public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_today date := private.ist_date(now());
  v_business businesses%ROWTYPE;
  v_ids uuid[];
  v_comm uuid[];
  v_other numeric(12,2) := round(coalesce(p_other_deduction, 0), 2);
  v_other_note text := btrim(coalesce(p_other_note, ''));
  v_reference text := btrim(coalesce(p_reference, ''));
  v_note text := btrim(coalesce(p_note, ''));
  v_hash text;
  v_id uuid;
  v_p payments%ROWTYPE;
  v_c commission_records%ROWTYPE;
  v_count int := 0;
  v_gross numeric(12,2) := 0;
  v_deduct numeric(12,2) := 0;
  v_last_paid date;
  v_money jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'VEYRA_AUTH_REQUIRED'; END IF;
  IF coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) THEN RAISE EXCEPTION 'VEYRA_FORBIDDEN'; END IF;
  PERFORM private.assert_active_member();
  IF NOT private.is_admin() THEN RAISE EXCEPTION 'VEYRA_FORBIDDEN'; END IF;
  IF p_business IS NULL OR p_request_key IS NULL OR p_transferred_on IS NULL THEN RAISE EXCEPTION 'VEYRA_INVALID_INPUT'; END IF;
  SELECT * INTO v_business FROM businesses WHERE id = p_business;
  IF NOT FOUND THEN RAISE EXCEPTION 'VEYRA_NOT_FOUND'; END IF;

  SELECT coalesce(array_agg(DISTINCT x ORDER BY x), '{}') INTO v_ids FROM unnest(coalesce(p_payment_ids, '{}')) x WHERE x IS NOT NULL;
  SELECT coalesce(array_agg(DISTINCT x ORDER BY x), '{}') INTO v_comm FROM unnest(coalesce(p_commission_ids, '{}')) x WHERE x IS NOT NULL;
  v_hash := md5(jsonb_build_array('payout', p_business, v_ids, p_transferred_on, v_comm, v_other, v_other_note, v_reference, v_note)::text);
  v_id := private.claim_request_key(p_business, p_request_key, 'payout', v_hash);
  IF v_id IS NOT NULL THEN RETURN v_id; END IF;

  IF cardinality(v_ids) < 1 OR v_other < 0 OR char_length(v_other_note) > 200 OR char_length(v_reference) > 100
     OR char_length(v_note) > 300 OR p_transferred_on > v_today THEN
    RAISE EXCEPTION 'VEYRA_INVALID_INPUT';
  END IF;

  -- Payments only, in id order (no appointment locks: the accepted appointment states are terminal).
  FOR v_p IN SELECT p.* FROM payments p WHERE p.id = ANY (v_ids) ORDER BY p.id FOR UPDATE OF p LOOP
    IF v_p.business_id <> p_business THEN RAISE EXCEPTION 'VEYRA_NOT_FOUND'; END IF;
    IF EXISTS (SELECT 1 FROM business_payout_items i WHERE i.payment_id = v_p.id AND NOT i.voided) THEN
      RAISE EXCEPTION 'VEYRA_ALREADY_TRANSFERRED';
    END IF;
    v_money := private.appointment_money(v_p.appointment_id);
    IF v_p.payment_type <> 'deposit' OR coalesce(v_money ->> 'deposit_payment_id', '') <> v_p.id::text
       OR coalesce(v_money ->> 'deposit_state', '') NOT IN ('eligible', 'needs_review', 'legacy')
       OR (v_money ->> 'deposit_state' = 'legacy' AND EXISTS (
             SELECT 1 FROM appointments a WHERE a.id = v_p.appointment_id
               AND a.status IN ('pending_payment', 'pending_approval', 'confirmed'))) THEN
      RAISE EXCEPTION 'VEYRA_INVALID_STATE';
    END IF;
    v_count := v_count + 1;
    v_gross := v_gross + v_p.amount;
    v_last_paid := greatest(v_last_paid, private.ist_date(v_p.paid_at));
  END LOOP;
  IF v_count <> cardinality(v_ids) THEN RAISE EXCEPTION 'VEYRA_NOT_FOUND'; END IF;
  IF p_transferred_on < v_last_paid THEN RAISE EXCEPTION 'VEYRA_INVALID_INPUT'; END IF;

  v_count := 0;
  FOR v_c IN SELECT c.* FROM commission_records c WHERE c.id = ANY (v_comm) ORDER BY c.id FOR UPDATE OF c LOOP
    IF v_c.business_id <> p_business THEN RAISE EXCEPTION 'VEYRA_NOT_FOUND'; END IF;
    IF v_c.status NOT IN ('pending', 'invoiced') OR v_c.commission_amount <= 0
       OR EXISTS (SELECT 1 FROM business_payout_deductions d WHERE d.commission_record_id = v_c.id AND NOT d.voided) THEN
      RAISE EXCEPTION 'VEYRA_INVALID_STATE';
    END IF;
    v_count := v_count + 1;
    v_deduct := v_deduct + v_c.commission_amount;
  END LOOP;
  IF v_count <> cardinality(v_comm) THEN RAISE EXCEPTION 'VEYRA_NOT_FOUND'; END IF;
  v_deduct := v_deduct + v_other;
  IF v_gross - v_deduct < 0 THEN RAISE EXCEPTION 'VEYRA_INVALID_INPUT'; END IF;

  INSERT INTO business_payouts (business_id, gross_amount, deduction_amount, amount, transferred_on, reference, note, created_by)
  VALUES (p_business, v_gross, v_deduct, v_gross - v_deduct, p_transferred_on, v_reference, v_note, v_uid)
  RETURNING id INTO v_id;
  INSERT INTO business_payout_items (payout_id, business_id, payment_id, amount)
  SELECT v_id, p_business, p.id, p.amount FROM payments p WHERE p.id = ANY (v_ids);
  INSERT INTO business_payout_deductions (payout_id, business_id, kind, amount, commission_record_id, previous_status)
  SELECT v_id, p_business, 'commission', c.commission_amount, c.id, c.status FROM commission_records c WHERE c.id = ANY (v_comm);
  UPDATE commission_records SET status = 'paid' WHERE id = ANY (v_comm);
  IF v_other > 0 THEN
    INSERT INTO business_payout_deductions (payout_id, business_id, kind, amount, note)
    VALUES (v_id, p_business, 'other', v_other, v_other_note);
  END IF;

  PERFORM public.notify(v_business.owner_id, 'payout', 'Rango''dan aktarım yapıldı',
    to_char(v_gross - v_deduct, 'FM999G999G990D00') || ' ₺ hesabınıza aktarıldı (' || cardinality(v_ids) || ' randevunun kaporası'
    || CASE WHEN v_deduct > 0 THEN ', ' || to_char(v_deduct, 'FM999G999G990D00') || ' ₺ kesinti' ELSE '' END || ').',
    '/isletme/gelir-gider');

  PERFORM private.store_request_key(p_business, p_request_key, 'payout', v_hash, v_id);
  RETURN v_id;
END;
$$;

-- A transfer recorded by mistake: voided (kept), its deposits become transferable again, deducted commission
-- records get their previous status back while they are still 'paid' (a later change by an admin is kept).
-- Idempotent.
CREATE OR REPLACE FUNCTION private.admin_void_business_payout(p_payout uuid, p_reason text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = private, public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_po business_payouts%ROWTYPE;
  v_owner uuid;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'VEYRA_AUTH_REQUIRED'; END IF;
  IF coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) THEN RAISE EXCEPTION 'VEYRA_FORBIDDEN'; END IF;
  PERFORM private.assert_active_member();
  IF NOT private.is_admin() THEN RAISE EXCEPTION 'VEYRA_FORBIDDEN'; END IF;
  IF p_payout IS NULL OR char_length(coalesce(v_reason, '')) > 200 THEN RAISE EXCEPTION 'VEYRA_INVALID_INPUT'; END IF;
  SELECT * INTO v_po FROM business_payouts WHERE id = p_payout FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'VEYRA_NOT_FOUND'; END IF;
  IF v_po.voided_at IS NOT NULL THEN RETURN; END IF;

  UPDATE business_payouts SET voided_at = now(), voided_by = v_uid, void_reason = v_reason WHERE id = v_po.id;
  UPDATE business_payout_items SET voided = true WHERE payout_id = v_po.id;
  UPDATE commission_records c SET status = coalesce(d.previous_status, c.status)
  FROM business_payout_deductions d
  WHERE d.payout_id = v_po.id AND d.commission_record_id = c.id AND NOT d.voided AND c.status = 'paid';
  UPDATE business_payout_deductions SET voided = true WHERE payout_id = v_po.id;

  SELECT b.owner_id INTO v_owner FROM businesses b WHERE b.id = v_po.business_id;
  PERFORM public.notify(v_owner, 'payout', 'Rango aktarım kaydı iptal edildi',
    to_char(v_po.transferred_on, 'DD.MM.YYYY') || ' tarihli ' || to_char(v_po.amount, 'FM999G999G990D00')
    || ' ₺ aktarım kaydı iptal edildi' || coalesce(': ' || v_reason, '') || '.',
    '/isletme/gelir-gider');
END;
$$;

-- Recent transfers (at most 200), optionally of one business.
CREATE OR REPLACE FUNCTION private.admin_business_payouts(p_business uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = private, public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'VEYRA_AUTH_REQUIRED'; END IF;
  IF coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) THEN RAISE EXCEPTION 'VEYRA_FORBIDDEN'; END IF;
  PERFORM private.assert_active_member();
  IF NOT private.is_admin() THEN RAISE EXCEPTION 'VEYRA_FORBIDDEN'; END IF;
  RETURN coalesce((
    SELECT jsonb_agg(x.j ORDER BY x.transferred_on DESC, x.created_at DESC)
    FROM (
      SELECT po.transferred_on, po.created_at, jsonb_build_object(
          'id', po.id, 'business_id', po.business_id, 'business_name', b.name,
          'gross_amount', po.gross_amount, 'deduction_amount', po.deduction_amount, 'amount', po.amount,
          'transferred_on', po.transferred_on, 'reference', po.reference, 'note', po.note,
          'item_count', (SELECT count(*) FROM business_payout_items i WHERE i.payout_id = po.id),
          'deduction_count', (SELECT count(*) FROM business_payout_deductions d WHERE d.payout_id = po.id),
          'created_at', po.created_at, 'voided_at', po.voided_at, 'void_reason', po.void_reason) AS j
      FROM business_payouts po JOIN businesses b ON b.id = po.business_id
      WHERE p_business IS NULL OR po.business_id = p_business
      ORDER BY po.transferred_on DESC, po.created_at DESC
      LIMIT 200
    ) x
  ), '[]'::jsonb);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_payout_candidates()
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = ''
AS $$ SELECT private.admin_payout_candidates(); $$;

CREATE OR REPLACE FUNCTION public.admin_record_business_payout(p_business uuid, p_payment_ids uuid[], p_transferred_on date,
  p_request_key uuid, p_commission_ids uuid[] DEFAULT '{}', p_other_deduction numeric DEFAULT 0, p_other_note text DEFAULT '',
  p_reference text DEFAULT '', p_note text DEFAULT '')
RETURNS uuid LANGUAGE sql SECURITY INVOKER SET search_path = ''
AS $$ SELECT private.admin_record_business_payout(p_business, p_payment_ids, p_transferred_on, p_request_key, p_commission_ids,
  p_other_deduction, p_other_note, p_reference, p_note); $$;

CREATE OR REPLACE FUNCTION public.admin_void_business_payout(p_payout uuid, p_reason text)
RETURNS void LANGUAGE sql SECURITY INVOKER SET search_path = ''
AS $$ SELECT private.admin_void_business_payout(p_payout, p_reason); $$;

CREATE OR REPLACE FUNCTION public.admin_business_payouts(p_business uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = ''
AS $$ SELECT private.admin_business_payouts(p_business); $$;

-- ===========================================================================
-- 5. Grants: implementation and wrapper both for authenticated (the wrappers are SECURITY INVOKER)
-- ===========================================================================
REVOKE EXECUTE ON FUNCTION private.business_record_collection(uuid, numeric, text, uuid, date, boolean, boolean) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.business_record_collection(uuid, numeric, text, uuid, date, boolean, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.business_record_collection(uuid, numeric, text, uuid, date, boolean, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.business_record_collection(uuid, numeric, text, uuid, date, boolean, boolean) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION private.business_retain_collection(uuid, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.business_retain_collection(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.business_retain_collection(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.business_retain_collection(uuid, text) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION private.business_record_refund(uuid, numeric, text, uuid, date, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.business_record_refund(uuid, numeric, text, uuid, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.business_record_refund(uuid, numeric, text, uuid, date, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.business_record_refund(uuid, numeric, text, uuid, date, text) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION private.business_add_expense(uuid, numeric, date, text, uuid, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.business_add_expense(uuid, numeric, date, text, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.business_add_expense(uuid, numeric, date, text, uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.business_add_expense(uuid, numeric, date, text, uuid, text) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION private.business_void_ledger_entry(uuid, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.business_void_ledger_entry(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.business_void_ledger_entry(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.business_void_ledger_entry(uuid, text) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION private.business_appointment_extras(uuid, uuid[]) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.business_appointment_extras(uuid, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.business_appointment_extras(uuid, uuid[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.business_appointment_extras(uuid, uuid[]) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION private.business_customer_list(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.business_customer_list(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.business_customer_list(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.business_customer_list(uuid) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION private.business_customer_detail(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.business_customer_detail(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.business_customer_detail(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.business_customer_detail(uuid) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION private.business_erase_customer(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.business_erase_customer(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.business_erase_customer(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.business_erase_customer(uuid) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION private.business_ledger(uuid, date, date, boolean) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.business_ledger(uuid, date, date, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.business_ledger(uuid, date, date, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.business_ledger(uuid, date, date, boolean) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION private.admin_payout_candidates() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_payout_candidates() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.admin_payout_candidates() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_payout_candidates() TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION private.admin_record_business_payout(uuid, uuid[], date, uuid, uuid[], numeric, text, text, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_record_business_payout(uuid, uuid[], date, uuid, uuid[], numeric, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.admin_record_business_payout(uuid, uuid[], date, uuid, uuid[], numeric, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_record_business_payout(uuid, uuid[], date, uuid, uuid[], numeric, text, text, text) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION private.admin_void_business_payout(uuid, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_void_business_payout(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.admin_void_business_payout(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_void_business_payout(uuid, text) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION private.admin_business_payouts(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_business_payouts(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.admin_business_payouts(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_business_payouts(uuid) TO authenticated, service_role;

RESET lock_timeout;

NOTIFY pgrst, 'reload schema';

COMMIT;
