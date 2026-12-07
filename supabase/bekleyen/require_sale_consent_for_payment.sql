/*
# Satış onayı – 2. adım: onaysız ödemeyi reddet (PayTR Çerçeve Ödeme Hizmeti Sözleşmesi md. 7.2)

BU DOSYA HENÜZ UYGULANMADI. Bu klasör (`supabase/bekleyen`) bilerek `supabase/migrations` dışında
tutulur, böylece bekleyen dosyaların hepsini birden uygulayan bir araç (ör. `supabase db push`)
bu adımı erken çalıştıramaz. Uyguladıktan sonra dosyayı, Supabase'in kaydettiği sürüm numarasıyla
`supabase/migrations/<sürüm>_require_sale_consent_for_payment.sql` olarak taşıyın.

APPLY ONLY AFTER the frontend that calls `record_sale_consent` before `pay_deposit` and before the
PayTR checkout (`paytr-token`) is live: the web site and every distributed mobile build. Applying it
earlier makes payments started from the old frontend fail with VEYRA_CONSENT_REQUIRED.

1. `private.pay_deposit` (test payments): one check is patched into the current definition from
   20261207110000_campaigns.sql (5 arguments): the payment is refused unless a sale confirmation with
   the same amounts is on record for the appointment. (Updated 7 Dec 2026: the earlier version of this
   file replaced a 3-argument function that no longer exists.)
2. PayTR payments: a BEFORE INSERT trigger on `private.paytr_orders` refuses to start a PayTR order
   (so no PayTR payment page is ever opened) without the same confirmation. It is a trigger on
   purpose: `paytr_begin_order` can be rewritten later without losing the check. The PayTR
   notification (`paytr_apply_callback`) is never blocked, because money already taken must always
   be recorded.

Re-running 20261207110000_campaigns.sql restores pay_deposit WITHOUT the check; run this file again
right after it. Check (must return true):
  SELECT position('VEYRA_CONSENT_REQUIRED' in pg_get_functiondef('private.pay_deposit(uuid,text,text,numeric,numeric)'::regprocedure)) > 0
     AND EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'paytr_orders_require_sale_consent');

Rollback (only if the site must go back to a frontend without the satış onayı): run the
private.pay_deposit definition from 20261207110000_campaigns.sql again and
  DROP TRIGGER IF EXISTS paytr_orders_require_sale_consent ON private.paytr_orders;
*/

-- Step 1 must be in place, otherwise every payment would fail with "relation does not exist".
DO $$
BEGIN
  IF to_regclass('public.sale_consents') IS NULL
     OR to_regprocedure('public.record_sale_consent(uuid,text,text)') IS NULL THEN
    RAISE EXCEPTION 'Önce 1. adım (record_sale_consent) uygulanmalı';
  END IF;
  IF to_regclass('private.paytr_orders') IS NULL THEN
    RAISE EXCEPTION 'private.paytr_orders bulunamadı: önce PayTR güncellemeleri uygulanmalı';
  END IF;
END $$;


-- Test payments: one check is added to the CURRENT private.pay_deposit (20261207110000_campaigns.sql,
-- 5 arguments: re-pricing and expected amounts come first), right before the business is read.
DROP FUNCTION IF EXISTS private.pay_deposit(uuid, text, text);  -- dead 3-argument overload, if a copy exists
DO $$
DECLARE
  v_def text;
  v_anchor text := E'  SELECT * INTO v_business FROM businesses WHERE id = v_appt.business_id;\n  IF v_business.owner_id IS NULL THEN RAISE EXCEPTION ''VEYRA_BOOKING_CLOSED''; END IF;';
  v_check text := E'  -- PayTR md. 7.2: the customer confirmed exactly these amounts.\n'
    || E'  IF NOT EXISTS (\n'
    || E'    SELECT 1 FROM sale_consents c\n'
    || E'    WHERE c.appointment_id = v_appt.id AND c.customer_id = v_uid\n'
    || E'      AND c.deposit_amount = v_appt.deposit_amount AND c.total_price = v_appt.total_price\n'
    || E'  ) THEN\n'
    || E'    RAISE EXCEPTION ''VEYRA_CONSENT_REQUIRED'';\n'
    || E'  END IF;\n\n';
BEGIN
  IF to_regprocedure('private.pay_deposit(uuid,text,text,numeric,numeric)') IS NULL THEN
    RAISE EXCEPTION 'Önce 20261207110000_campaigns.sql uygulanmalı (pay_deposit 5 parametreli olmalı)';
  END IF;
  v_def := pg_get_functiondef('private.pay_deposit(uuid,text,text,numeric,numeric)'::regprocedure);
  IF position('VEYRA_CONSENT_REQUIRED' IN v_def) > 0 THEN RETURN; END IF;  -- already applied
  IF position(v_anchor IN v_def) = 0 THEN
    RAISE EXCEPTION 'pay_deposit beklenen biçimde değil; kontrolü elle ekleyin';
  END IF;
  EXECUTE replace(v_def, v_anchor, v_check || v_anchor);
END $$;

-- ---------------------------------------------------------------------------
-- PayTR: no order (and so no PayTR payment page) without a sale confirmation.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.require_sale_consent_for_paytr_order()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = private, public
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM sale_consents c
    JOIN appointments a ON a.id = c.appointment_id
    WHERE c.appointment_id = NEW.appointment_id AND c.customer_id = NEW.customer_id
      AND c.deposit_amount = a.deposit_amount AND c.total_price = a.total_price
  ) THEN
    RAISE EXCEPTION 'VEYRA_CONSENT_REQUIRED';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION private.require_sale_consent_for_paytr_order() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS paytr_orders_require_sale_consent ON private.paytr_orders;
CREATE TRIGGER paytr_orders_require_sale_consent
  BEFORE INSERT ON private.paytr_orders
  FOR EACH ROW EXECUTE FUNCTION private.require_sale_consent_for_paytr_order();
