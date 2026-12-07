/*
  # Ödeme sonrası randevu mesajlaşması

  Mevcut randevu sohbeti (appointment_messages, send_appointment_message, okunma, engelleme, şikâyet)
  korunur; eski iOS sürümünün çağırdığı RPC'ler ve sütunlar değişmez.

  1. `public.appointment_conversations`: randevu başına EN FAZLA BİR sohbet (appointment_id birincil anahtar).
     - Yalnızca sunucu açar: `payments` satırı kapora ödemesi olarak 'paid' durumuna geçtiğinde
       (PayTR bildirimi HMAC ile doğrulandıktan sonra paytr_apply_callback, ya da test modunda pay_deposit).
     - Ödeme beklerken veya başarısız olduğunda sohbet açılmaz. Tekrarlanan ödeme bildirimi
       (aynı ya da farklı sipariş) ikinci sohbet oluşturamaz (ON CONFLICT DO NOTHING).
     - KARAR: Kaporasız (0 ₺) randevularda doğrulanmış ödeme olmadığından yeni sohbet açılmaz.
       Bu dosya uygulanmadan önce mesajı olan sohbetler geçmişleri kaybolmasın diye açık sayılır.
  2. send_appointment_message artık sohbet kaydı olmadan mesaj kabul etmez (VEYRA_CHAT_CLOSED).
     Bildirim bağlantıları ilgili randevuyu açar: /randevularim?randevu=<id>&mesaj=1 ve
     /isletme/randevular?randevu=<id> (eski uygulama sorgu parametresini yok sayıp listeyi açar).
  3. Mesajları yalnızca randevunun müşterisi ve işletmenin yetkili kullanıcısı (sahibi) okuyabilir;
     yöneticinin doğrudan okuma yetkisi kaldırıldı (şikâyetler içerik anlık görüntüsüyle incelenir).
  4. Yeni RPC'ler
     - appointment_chat_info(p_appointment) → jsonb: sohbet başlığı (işletme profil adı), hizmet, randevu
       zamanı, durum, gönderilebilir mi. İşletmenin telefonu/e-postası hiçbir alanda yer almaz.
     - unread_message_counts() → (appointment_id, unread): web ve mobilde rozetler için.

  Geri alma: send_appointment_message'ı 20261127140000 dosyasındaki tanıma döndürün,
  appointment_messages_select politikasını aynı dosyadaki haline getirin, sonra
    DROP TRIGGER payments_open_conversation ON public.payments;
    DROP FUNCTION public.appointment_chat_info(uuid), private.appointment_chat_info(uuid),
      public.unread_message_counts(), private.unread_message_counts(), private.open_conversation_on_payment();
    DROP TABLE public.appointment_conversations;
*/

CREATE TABLE IF NOT EXISTS public.appointment_conversations (
  appointment_id uuid PRIMARY KEY REFERENCES public.appointments(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  payment_id uuid REFERENCES public.payments(id) ON DELETE SET NULL,
  opened_via text NOT NULL CHECK (opened_via IN ('payment', 'legacy')),
  opened_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS appointment_conversations_customer_idx ON public.appointment_conversations (customer_id);
CREATE INDEX IF NOT EXISTS appointment_conversations_business_idx ON public.appointment_conversations (business_id);

ALTER TABLE public.appointment_conversations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.appointment_conversations FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.appointment_conversations TO authenticated;
GRANT ALL ON public.appointment_conversations TO service_role;

DROP POLICY IF EXISTS appointment_conversations_select ON public.appointment_conversations;
CREATE POLICY appointment_conversations_select ON public.appointment_conversations FOR SELECT TO authenticated USING (
  ((SELECT auth.jwt()) ->> 'is_anonymous')::boolean IS NOT TRUE
  AND (SELECT private.is_active_member())
  AND (customer_id = (SELECT auth.uid()) OR private.owns_business(business_id))
);

-- Opened by the server when a deposit payment becomes 'paid' (verified callback or test-mode payment).
CREATE OR REPLACE FUNCTION private.open_conversation_on_payment()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = private, public AS $$
BEGIN
  IF NEW.status = 'paid' AND NEW.amount > 0 AND NEW.payment_type = 'deposit'
     AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'paid') THEN
    INSERT INTO appointment_conversations (appointment_id, customer_id, business_id, payment_id, opened_via)
    VALUES (NEW.appointment_id, NEW.customer_id, NEW.business_id, NEW.id, 'payment')
    ON CONFLICT (appointment_id) DO NOTHING;
  END IF;
  RETURN NULL;
END;
$$;
REVOKE EXECUTE ON FUNCTION private.open_conversation_on_payment() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS payments_open_conversation ON public.payments;
CREATE TRIGGER payments_open_conversation AFTER INSERT OR UPDATE OF status ON public.payments
  FOR EACH ROW EXECUTE FUNCTION private.open_conversation_on_payment();

-- Backfill: deposits paid before this release, then chats that already have history.
INSERT INTO public.appointment_conversations (appointment_id, customer_id, business_id, payment_id, opened_via, opened_at)
SELECT DISTINCT ON (p.appointment_id) p.appointment_id, p.customer_id, p.business_id, p.id, 'payment', coalesce(p.paid_at, p.created_at)
FROM public.payments p
WHERE p.payment_type = 'deposit' AND p.amount > 0 AND p.paid_at IS NOT NULL
  AND p.status IN ('paid', 'refund_pending', 'refunded')
ORDER BY p.appointment_id, p.paid_at
ON CONFLICT (appointment_id) DO NOTHING;

INSERT INTO public.appointment_conversations (appointment_id, customer_id, business_id, opened_via, opened_at)
SELECT a.id, a.customer_id, a.business_id, 'legacy', min(m.created_at)
FROM public.appointments a JOIN public.appointment_messages m ON m.appointment_id = a.id
GROUP BY a.id, a.customer_id, a.business_id
ON CONFLICT (appointment_id) DO NOTHING;

-- Participants only (no admin read). Hidden and blocked messages stay out, as before.
DROP POLICY IF EXISTS appointment_messages_select ON public.appointment_messages;
CREATE POLICY appointment_messages_select ON public.appointment_messages FOR SELECT TO authenticated USING (
  ((SELECT auth.jwt()) ->> 'is_anonymous')::boolean IS NOT TRUE
  AND (SELECT private.is_active_member())
  AND appointment_messages.hidden_at IS NULL
  AND EXISTS (SELECT 1 FROM public.appointments a
              WHERE a.id = appointment_messages.appointment_id
                AND (a.customer_id = (SELECT auth.uid()) OR private.owns_business(a.business_id)))
  AND NOT EXISTS (SELECT 1 FROM public.user_blocks ub
                  WHERE ub.blocker_id = (SELECT auth.uid()) AND ub.blocked_id = appointment_messages.sender_id)
);

-- send_appointment_message: conversation gate + links to the appointment.
DO $$
DECLARE
  v_def text;
  v_gate text := E'    RAISE EXCEPTION ''VEYRA_CHAT_CLOSED'';\n  END IF;\n';
  v_link_b text := '''/isletme/randevular'');';
  v_link_c text := '''/randevularim'');';
BEGIN
  v_def := pg_get_functiondef('private.send_appointment_message(uuid,text)'::regprocedure);
  IF position('appointment_conversations' IN v_def) > 0 THEN RETURN; END IF;
  IF position(v_gate IN v_def) = 0 OR position(v_link_b IN v_def) = 0 OR position(v_link_c IN v_def) = 0 THEN
    RAISE EXCEPTION 'send_appointment_message has an unexpected shape; patch it by hand';
  END IF;
  v_def := replace(v_def, v_gate, v_gate
    || E'  -- Only after a server-verified deposit payment (one conversation per appointment).\n'
    || E'  IF NOT EXISTS (SELECT 1 FROM appointment_conversations WHERE appointment_id = v_appt.id) THEN\n'
    || E'    RAISE EXCEPTION ''VEYRA_CHAT_CLOSED'';\n  END IF;\n');
  v_def := replace(v_def, v_link_b, '''/isletme/randevular?randevu='' || v_appt.id);');
  v_def := replace(v_def, v_link_c, '''/randevularim?randevu='' || v_appt.id || ''&mesaj=1'');');
  EXECUTE v_def;
END $$;

-- Header data for the chat screen. Never includes the business phone or e-mail.
CREATE OR REPLACE FUNCTION private.appointment_chat_info(p_appointment uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = private, public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_appt appointments%ROWTYPE;
  v_business businesses%ROWTYPE;
  v_role text;
  v_open boolean;
  v_window boolean;
  v_unread integer;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'VEYRA_AUTH_REQUIRED'; END IF;
  PERFORM private.assert_active_member();
  SELECT * INTO v_appt FROM appointments WHERE id = p_appointment;
  IF NOT FOUND THEN RAISE EXCEPTION 'VEYRA_NOT_FOUND'; END IF;
  SELECT * INTO v_business FROM businesses WHERE id = v_appt.business_id;
  IF v_appt.customer_id = v_uid THEN v_role := 'customer';
  ELSIF private.owns_business(v_business.id) THEN v_role := 'business';
  ELSE RAISE EXCEPTION 'VEYRA_NOT_FOUND';
  END IF;

  v_open := EXISTS (SELECT 1 FROM appointment_conversations WHERE appointment_id = v_appt.id);
  v_window := v_appt.status IN ('pending_approval', 'confirmed')
              OR (v_appt.status IN ('completed', 'no_show') AND v_appt.ends_at > now() - interval '7 days');
  SELECT count(*) INTO v_unread FROM appointment_messages m
  WHERE m.appointment_id = v_appt.id AND m.read_at IS NULL AND m.hidden_at IS NULL AND m.sender_role <> v_role;

  RETURN jsonb_build_object(
    'appointment_id', v_appt.id,
    'booking_code', v_appt.booking_code,
    'role', v_role,
    'title', CASE WHEN v_role = 'customer' THEN v_business.name
                  ELSE coalesce(nullif((SELECT full_name FROM profiles WHERE id = v_appt.customer_id), ''), 'Müşteri') END,
    'business_name', v_business.name,
    'business_slug', v_business.slug,
    'business_logo_url', v_business.logo_url,
    'service_name', v_appt.service_name,
    'employee_name', v_appt.employee_name,
    'starts_at', v_appt.starts_at,
    'ends_at', v_appt.ends_at,
    'status', v_appt.status,
    'conversation_open', v_open,
    'can_send', v_open AND v_window,
    'unread', v_unread);
END;
$$;

CREATE OR REPLACE FUNCTION private.unread_message_counts()
RETURNS TABLE (appointment_id uuid, unread integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = private, public AS $$
  SELECT m.appointment_id, count(*)::integer
  FROM appointment_messages m
  JOIN appointments a ON a.id = m.appointment_id
  WHERE private.is_active_member()
    AND m.read_at IS NULL AND m.hidden_at IS NULL
    AND ((a.customer_id = auth.uid() AND m.sender_role = 'business')
         OR (m.sender_role = 'customer' AND private.owns_business(a.business_id)))
    AND NOT EXISTS (SELECT 1 FROM user_blocks ub WHERE ub.blocker_id = auth.uid() AND ub.blocked_id = m.sender_id)
  GROUP BY m.appointment_id;
$$;

CREATE OR REPLACE FUNCTION public.appointment_chat_info(p_appointment uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$ SELECT private.appointment_chat_info(p_appointment); $$;
CREATE OR REPLACE FUNCTION public.unread_message_counts()
RETURNS TABLE (appointment_id uuid, unread integer)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$ SELECT * FROM private.unread_message_counts(); $$;

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['appointment_chat_info(uuid)', 'unread_message_counts()'] LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION private.%s FROM PUBLIC, anon', f);
    EXECUTE format('REVOKE EXECUTE ON FUNCTION public.%s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION private.%s TO authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO authenticated, service_role', f);
  END LOOP;
END $$;

-- Business contact details for the people who manage the listing (new app: replaces reading
-- businesses.phone/email directly, so the column grant can later be revoked from customers;
-- see supabase/bekleyen/hide_business_phone_from_customers.sql).
CREATE OR REPLACE FUNCTION private.business_private_contact(p_business uuid)
RETURNS TABLE (phone text, email text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = private, public AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'VEYRA_AUTH_REQUIRED'; END IF;
  IF NOT private.can_edit_catalog(p_business) THEN RAISE EXCEPTION 'VEYRA_FORBIDDEN'; END IF;
  RETURN QUERY SELECT b.phone, b.email FROM businesses b WHERE b.id = p_business;
END;
$$;
CREATE OR REPLACE FUNCTION public.business_private_contact(p_business uuid)
RETURNS TABLE (phone text, email text)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$ SELECT * FROM private.business_private_contact(p_business); $$;
REVOKE EXECUTE ON FUNCTION private.business_private_contact(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.business_private_contact(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.business_private_contact(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.business_private_contact(uuid) TO authenticated, service_role;


NOTIFY pgrst, 'reload schema';
