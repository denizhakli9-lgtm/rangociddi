/*
  # Kampanyalar ve indirimli fiyatlandırma

  ## Tablolar
  - `public.campaigns`: ad, başlangıç/bitiş, indirim türü (yüzde | sabit TL), tutar, hizmet kapsamı
    (tümü | tek kategori | seçili hizmetler), durum (active | stopped). "Planlandı" durumu türetilir
    (starts_at > now()).
    - owner_type = 'business': işletmenin kendi kampanyası (indirimi işletme karşılar).
    - owner_type = 'platform': Rango yöneticisinin kampanyası (tek işletme, seçili işletmeler veya tüm platform).
  - `public.campaign_businesses`: scope = 'selected' kampanyaların işletmeleri.
  - `public.campaign_services`: service_scope = 'services' kampanyaların hizmetleri.
  - Okuma RLS ile: yönetici hepsini, işletme sahibi kendi işletmesine uygulanan kampanyaları görür.
    Yazma yalnızca RPC'lerle; tüm yetki kontrolü sunucudadır.

  ## Fiyat kuralı (tek kaynak: private.best_campaign)
  - Bir hizmete o anda (ödeme/rezervasyon anı) geçerli kampanyalardan YALNIZCA müşteriye en yüksek
    indirimi sağlayan TEK kampanya uygulanır (mevcut bir birleştirme kuralı yoktu).
  - Yüzde indirim: round(fiyat * oran / 100, 2); sabit indirim: tutar. İndirim fiyatı aşamaz → fiyat 0'ın altına düşmez.
  - Rango hizmet bedeli bugün yoktur; ödeme özetinde ayrı satır olarak 0 ₺ gösterilir
    (appointments.service_fee = 0, ileride kullanılmak üzere).

  ## Randevu ve ödeme
  - create_appointment indirimli tutarı hesaplar. Eski iOS sürümünün okuduğu `total_price`,
    `deposit_amount`, `remaining_amount` sütunları ÖDENECEK (indirimli) tutarları taşır; yeni sütunlar
    `list_price`, `discount_amount`, `campaign_id`, `campaign_name`, `campaign_funded_by`, `service_fee`
    uygulanan kampanyanın anlık görüntüsüdür. Kampanya sonradan değişse/bitse de eski randevular aynı görünür.
  - create_appointment'a isteğe bağlı `p_expected_total` eklendi (DROP + yeniden oluşturma, DEFAULT NULL;
    eski uygulamanın 4 parametreli çağrısı aynen çalışır). Müşterinin gördüğü toplam sunucu ile tutmazsa
    `VEYRA_INVALID_STATE_PRICE_CHANGED` döner ve hiçbir şey kaydedilmez.
  - Ödeme başlarken (prepare_payment, paytr_begin_order, pay_deposit) kampanya yeniden doğrulanır.
    Tutar değiştiyse randevu yeni tutara güncellenir, satış onayı silinir ve ödeme BAŞLATILMAZ;
    müşteri yeni toplamı görüp onayladıktan sonra tekrar dener.
    - paytr_begin_order(p_user, p_appointment, p_oid, p_expected_kurus DEFAULT NULL) bu durumda
      {"error":"VEYRA_INVALID_STATE_PRICE_CHANGED", ...} döner (istisna atmaz, böylece güncelleme kalıcı olur).
    - pay_deposit(..., p_expected_deposit DEFAULT NULL) bu durumda 'price_changed' döner.
    - Hata kodu eski uygulamada VEYRA_INVALID_STATE ailesine düşer; eski ödeme ekranı sayfayı yeniden
      yükler ve yeni tutarı gösterir.
  - Her PayTR siparişi o anki tutarların anlık görüntüsünü (`paytr_orders.price_snapshot`) saklar;
    ödeme başarılı olduğunda randevu, müşterinin ödediği siparişin tutarlarına sabitlenir.
  - Kapora 0 ile 1 TL arasında çıkarsa 1 TL'ye yuvarlanır (PayTR alt sınırı); toplam 1 TL'nin altındaysa kapora alınmaz.

  ## Komisyon ve hakediş (mevcut kurallar korunur)
  - Komisyon, mevcut kuralla işletme "tamamlandı" dediğinde `total_price` üzerinden hesaplanır.
    İşletme kampanyasında bu indirimli fiyattır (indirimi işletme karşılar).
  - KARAR: Rango (platform) kampanyalarının maliyetini Rango üstlenir. Komisyon liste fiyatı üzerinden
    hesaplanır ve indirim tutarı `commission_records.platform_discount_amount` olarak
    "bekleyen Rango katkısı" kaydedilir. İşletmenin hakedişinden OTOMATİK DÜŞÜLMEZ; yönetici öder ve
    admin_set_platform_discount_status ile "settled" olarak işaretler.

  Geri alma: dosyanın sonundaki "Geri alma" bloğuna bakın.
*/

-- ---------------------------------------------------------------------------
-- 1. Tablolar
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.campaigns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 2 AND 80),
  owner_type text NOT NULL CHECK (owner_type IN ('business', 'platform')),
  scope text NOT NULL CHECK (scope IN ('business', 'selected', 'platform')),
  business_id uuid REFERENCES public.businesses(id) ON DELETE CASCADE,
  discount_type text NOT NULL CHECK (discount_type IN ('percentage', 'fixed')),
  discount_value numeric(10,2) NOT NULL CHECK (discount_value > 0 AND discount_value <= 1000000
                                               AND (discount_type <> 'percentage' OR discount_value <= 100)),
  service_scope text NOT NULL CHECK (service_scope IN ('all', 'category', 'services')),
  service_category_id uuid REFERENCES public.service_categories(id) ON DELETE SET NULL,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'stopped')),
  stopped_at timestamptz,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT campaigns_period CHECK (ends_at > starts_at),
  CONSTRAINT campaigns_scope_business CHECK ((scope = 'business') = (business_id IS NOT NULL)),
  CONSTRAINT campaigns_owner_scope CHECK (owner_type = 'platform' OR scope = 'business')
);
CREATE INDEX IF NOT EXISTS campaigns_live_idx ON public.campaigns (ends_at) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS campaigns_business_idx ON public.campaigns (business_id) WHERE business_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.campaign_businesses (
  campaign_id uuid NOT NULL REFERENCES public.campaigns(id) ON DELETE CASCADE,
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  PRIMARY KEY (campaign_id, business_id)
);
CREATE INDEX IF NOT EXISTS campaign_businesses_business_idx ON public.campaign_businesses (business_id);

CREATE TABLE IF NOT EXISTS public.campaign_services (
  campaign_id uuid NOT NULL REFERENCES public.campaigns(id) ON DELETE CASCADE,
  service_id uuid NOT NULL REFERENCES public.services(id) ON DELETE CASCADE,
  PRIMARY KEY (campaign_id, service_id)
);
CREATE INDEX IF NOT EXISTS campaign_services_service_idx ON public.campaign_services (service_id);

DROP TRIGGER IF EXISTS campaigns_updated_at ON public.campaigns;
CREATE TRIGGER campaigns_updated_at BEFORE UPDATE ON public.campaigns
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.campaign_businesses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.campaign_services ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.campaigns, public.campaign_businesses, public.campaign_services FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.campaigns, public.campaign_businesses, public.campaign_services TO authenticated;
GRANT ALL ON public.campaigns, public.campaign_businesses, public.campaign_services TO service_role;

DROP POLICY IF EXISTS campaigns_select ON public.campaigns;
CREATE POLICY campaigns_select ON public.campaigns FOR SELECT TO authenticated USING (
  ((SELECT auth.jwt()) ->> 'is_anonymous')::boolean IS NOT TRUE
  AND (
    (SELECT private.is_admin())
    OR (business_id IS NOT NULL AND private.owns_business(business_id))
    OR (scope = 'selected' AND EXISTS (
          SELECT 1 FROM public.campaign_businesses cb
          WHERE cb.campaign_id = campaigns.id AND private.owns_business(cb.business_id)))
    OR (scope = 'platform' AND EXISTS (
          SELECT 1 FROM public.businesses b WHERE b.owner_id = (SELECT auth.uid())))
  )
);

DROP POLICY IF EXISTS campaign_businesses_select ON public.campaign_businesses;
CREATE POLICY campaign_businesses_select ON public.campaign_businesses FOR SELECT TO authenticated USING (
  ((SELECT auth.jwt()) ->> 'is_anonymous')::boolean IS NOT TRUE
  AND ((SELECT private.is_admin()) OR private.owns_business(business_id))
);

DROP POLICY IF EXISTS campaign_services_select ON public.campaign_services;
CREATE POLICY campaign_services_select ON public.campaign_services FOR SELECT TO authenticated USING (
  ((SELECT auth.jwt()) ->> 'is_anonymous')::boolean IS NOT TRUE
  AND campaign_id IN (SELECT c.id FROM public.campaigns c)
);

-- Snapshot columns (additive, nullable or defaulted: the old app keeps reading appointments.*).
ALTER TABLE public.appointments
  ADD COLUMN IF NOT EXISTS list_price numeric(10,2),
  ADD COLUMN IF NOT EXISTS discount_amount numeric(10,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS campaign_id uuid REFERENCES public.campaigns(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS campaign_name text,
  ADD COLUMN IF NOT EXISTS campaign_funded_by text,
  ADD COLUMN IF NOT EXISTS service_fee numeric(10,2) NOT NULL DEFAULT 0;
DO $$ BEGIN
  ALTER TABLE public.appointments ADD CONSTRAINT appointments_campaign_funded_by_check
    CHECK (campaign_funded_by IS NULL OR campaign_funded_by IN ('business', 'platform'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
CREATE INDEX IF NOT EXISTS appointments_campaign_idx ON public.appointments (campaign_id) WHERE campaign_id IS NOT NULL;

ALTER TABLE private.paytr_orders ADD COLUMN IF NOT EXISTS price_snapshot jsonb;

ALTER TABLE public.sale_consents
  ADD COLUMN IF NOT EXISTS list_price numeric(10,2),
  ADD COLUMN IF NOT EXISTS discount_amount numeric(10,2),
  ADD COLUMN IF NOT EXISTS campaign_name text,
  ADD COLUMN IF NOT EXISTS service_fee numeric(10,2);

ALTER TABLE public.commission_records
  ADD COLUMN IF NOT EXISTS platform_discount_amount numeric(10,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS platform_discount_status text NOT NULL DEFAULT 'none';
DO $$ BEGIN
  ALTER TABLE public.commission_records ADD CONSTRAINT commission_records_platform_discount_status_check
    CHECK (platform_discount_status IN ('none', 'pending', 'settled'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Rango-funded campaigns: the price each covered service had when the campaign was saved (or when the
-- service was added while the campaign runs). The platform discount is computed on
-- least(current price, this price), so raising a list price during a Rango campaign cannot increase what
-- Rango owes (the customer pays the difference instead).
CREATE TABLE IF NOT EXISTS private.campaign_price_basis (
  campaign_id uuid NOT NULL REFERENCES public.campaigns(id) ON DELETE CASCADE,
  service_id uuid NOT NULL REFERENCES public.services(id) ON DELETE CASCADE,
  price numeric(10,2) NOT NULL,
  PRIMARY KEY (campaign_id, service_id)
);
CREATE INDEX IF NOT EXISTS campaign_price_basis_service_idx ON private.campaign_price_basis (service_id);
REVOKE ALL ON private.campaign_price_basis FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Fiyat hesabı (tek kaynak)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.campaign_discount(p_type text, p_value numeric, p_list numeric)
RETURNS numeric LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT greatest(0, least(coalesce(p_list, 0),
    CASE WHEN p_type = 'percentage' THEN round(coalesce(p_list, 0) * p_value / 100, 2) ELSE p_value END))::numeric(10,2);
$$;

-- Deposit for a payable total. Same rule as before, plus the PayTR minimum of 1 TL.
CREATE OR REPLACE FUNCTION private.deposit_for(p_type text, p_value numeric, p_total numeric)
RETURNS numeric LANGUAGE plpgsql IMMUTABLE SET search_path = '' AS $$
DECLARE
  v numeric(10,2);
BEGIN
  IF coalesce(p_total, 0) <= 0 THEN RETURN 0; END IF;
  IF p_type = 'percentage' THEN
    v := round(p_total * p_value / 100, 2);
  ELSE
    v := least(p_value, p_total);
  END IF;
  IF v > 0 AND v < 1 THEN
    v := CASE WHEN p_total >= 1 THEN 1 ELSE 0 END;
  END IF;
  RETURN v;
END;
$$;

-- The single campaign that gives the customer the largest discount on this service at p_at.
CREATE OR REPLACE FUNCTION private.best_campaign(p_service uuid, p_list numeric, p_at timestamptz DEFAULT now())
RETURNS TABLE (campaign_id uuid, campaign_name text, funded_by text, discount_type text,
               discount_value numeric, discount_amount numeric, ends_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = private, public AS $$
  SELECT c.id, c.name, c.owner_type, c.discount_type, c.discount_value, d.amt, c.ends_at
  FROM services s
  JOIN campaigns c ON c.status = 'active' AND c.starts_at <= p_at AND c.ends_at > p_at
  CROSS JOIN LATERAL (SELECT private.campaign_discount(c.discount_type, c.discount_value,
    CASE WHEN c.owner_type = 'platform'
         THEN least(p_list, coalesce((SELECT pb.price FROM campaign_price_basis pb
                                      WHERE pb.campaign_id = c.id AND pb.service_id = s.id), p_list))
         ELSE p_list END) AS amt) d
  WHERE s.id = p_service
    AND (c.scope = 'platform'
         OR c.business_id = s.business_id
         OR (c.scope = 'selected' AND EXISTS (SELECT 1 FROM campaign_businesses cb
                                              WHERE cb.campaign_id = c.id AND cb.business_id = s.business_id)))
    AND (c.service_scope = 'all'
         OR (c.service_scope = 'category' AND c.service_category_id IS NOT NULL AND c.service_category_id = s.category_id)
         OR (c.service_scope = 'services' AND EXISTS (SELECT 1 FROM campaign_services cs
                                                      WHERE cs.campaign_id = c.id AND cs.service_id = s.id)))
    AND d.amt > 0
  ORDER BY d.amt DESC, c.ends_at ASC, c.created_at ASC, c.id
  LIMIT 1;
$$;
REVOKE EXECUTE ON FUNCTION private.best_campaign(uuid, numeric, timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION private.campaign_discount(text, numeric, numeric) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION private.deposit_for(text, numeric, numeric) FROM PUBLIC, anon;

-- Public price list of a business: what the profile, the booking wizard and the summary show.
CREATE OR REPLACE FUNCTION private.business_service_prices(p_business uuid)
RETURNS TABLE (service_id uuid, list_price numeric, discount_amount numeric, final_price numeric,
               campaign_id uuid, campaign_name text, campaign_ends_at timestamptz,
               discount_type text, discount_value numeric, funded_by text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = private, public AS $$
  SELECT s.id, s.price, coalesce(bc.discount_amount, 0), s.price - coalesce(bc.discount_amount, 0),
         bc.campaign_id, bc.campaign_name, bc.ends_at, bc.discount_type, bc.discount_value, bc.funded_by
  FROM services s
  JOIN businesses b ON b.id = s.business_id
  LEFT JOIN LATERAL private.best_campaign(s.id, s.price, now()) bc ON true
  WHERE s.business_id = p_business
    AND s.is_active
    AND (b.status = 'approved'
         OR (auth.uid() IS NOT NULL AND (private.owns_business(b.id) OR private.is_admin())));
$$;
CREATE OR REPLACE FUNCTION public.business_service_prices(p_business uuid)
RETURNS TABLE (service_id uuid, list_price numeric, discount_amount numeric, final_price numeric,
               campaign_id uuid, campaign_name text, campaign_ends_at timestamptz,
               discount_type text, discount_value numeric, funded_by text)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT * FROM private.business_service_prices(p_business);
$$;
REVOKE EXECUTE ON FUNCTION private.business_service_prices(uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.business_service_prices(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.business_service_prices(uuid) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.business_service_prices(uuid) TO anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. Kampanya yönetimi (yetki tamamen sunucuda)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.write_campaign(
  p_owner_type text, p_id uuid, p_scope text, p_businesses uuid[], p_name text,
  p_starts_at timestamptz, p_ends_at timestamptz, p_discount_type text, p_discount_value numeric,
  p_service_scope text, p_category uuid, p_services uuid[])
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = private, public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_name text := regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g');
  v_old campaigns%ROWTYPE;
  v_business uuid;
  v_businesses uuid[] := ARRAY(SELECT DISTINCT x FROM unnest(coalesce(p_businesses, '{}'::uuid[])) x WHERE x IS NOT NULL);
  v_services uuid[] := ARRAY(SELECT DISTINCT x FROM unnest(coalesce(p_services, '{}'::uuid[])) x WHERE x IS NOT NULL);
  v_starts timestamptz := p_starts_at;
  v_id uuid;
BEGIN
  IF char_length(v_name) NOT BETWEEN 2 AND 80
     OR p_starts_at IS NULL OR p_ends_at IS NULL OR p_ends_at <= p_starts_at
     OR p_ends_at <= now()
     OR p_ends_at - p_starts_at > interval '366 days'
     OR p_starts_at > now() + interval '365 days'
     OR p_discount_type NOT IN ('percentage', 'fixed')
     OR p_discount_value IS NULL OR p_discount_value <= 0 OR p_discount_value > 1000000
     OR (p_discount_type = 'percentage' AND p_discount_value > 100)
     OR p_scope NOT IN ('business', 'selected', 'platform')
     OR p_service_scope NOT IN ('all', 'category', 'services') THEN
    RAISE EXCEPTION 'VEYRA_INVALID_INPUT';
  END IF;
  IF round(p_discount_value, 2) <> p_discount_value THEN RAISE EXCEPTION 'VEYRA_INVALID_INPUT'; END IF;

  IF p_scope = 'business' THEN
    IF cardinality(v_businesses) <> 1 THEN RAISE EXCEPTION 'VEYRA_INVALID_INPUT'; END IF;
    v_business := v_businesses[1];
    IF NOT EXISTS (SELECT 1 FROM businesses WHERE id = v_business) THEN RAISE EXCEPTION 'VEYRA_NOT_FOUND'; END IF;
  ELSIF p_scope = 'selected' THEN
    IF cardinality(v_businesses) NOT BETWEEN 1 AND 500 THEN RAISE EXCEPTION 'VEYRA_INVALID_INPUT'; END IF;
    IF (SELECT count(*) FROM businesses WHERE id = ANY (v_businesses)) <> cardinality(v_businesses) THEN
      RAISE EXCEPTION 'VEYRA_NOT_FOUND';
    END IF;
  ELSIF cardinality(v_businesses) > 0 THEN
    RAISE EXCEPTION 'VEYRA_INVALID_INPUT';
  END IF;

  -- A category or a service list only makes sense inside one business.
  IF p_service_scope <> 'all' AND p_scope <> 'business' THEN RAISE EXCEPTION 'VEYRA_INVALID_INPUT'; END IF;
  IF p_service_scope = 'category' THEN
    IF p_category IS NULL OR NOT EXISTS (SELECT 1 FROM service_categories WHERE id = p_category AND business_id = v_business) THEN
      RAISE EXCEPTION 'VEYRA_NOT_FOUND';
    END IF;
  END IF;
  IF p_service_scope = 'services' THEN
    IF cardinality(v_services) NOT BETWEEN 1 AND 1000 THEN RAISE EXCEPTION 'VEYRA_INVALID_INPUT'; END IF;
    IF (SELECT count(*) FROM services WHERE id = ANY (v_services) AND business_id = v_business) <> cardinality(v_services) THEN
      RAISE EXCEPTION 'VEYRA_NOT_FOUND';
    END IF;
  END IF;

  IF p_id IS NOT NULL THEN
    SELECT * INTO v_old FROM campaigns WHERE id = p_id FOR UPDATE;
    IF NOT FOUND OR v_old.owner_type <> p_owner_type THEN RAISE EXCEPTION 'VEYRA_NOT_FOUND'; END IF;
    IF p_owner_type = 'business' AND v_old.business_id <> v_business THEN RAISE EXCEPTION 'VEYRA_NOT_FOUND'; END IF;
    -- A running campaign keeps its real start; a new start in the past simply means "from now".
    IF v_starts < now() AND v_old.starts_at <= now() THEN v_starts := least(v_old.starts_at, now()); END IF;
  ELSE
    IF v_starts < now() THEN v_starts := now(); END IF;
    IF p_owner_type = 'business' AND (SELECT count(*) FROM campaigns
         WHERE business_id = v_business AND owner_type = 'business' AND status = 'active' AND ends_at > now()) >= 20 THEN
      RAISE EXCEPTION 'VEYRA_LIMIT';
    END IF;
  END IF;

  IF p_id IS NULL THEN
    INSERT INTO campaigns (name, owner_type, scope, business_id, discount_type, discount_value, service_scope,
                           service_category_id, starts_at, ends_at, created_by, updated_by)
    VALUES (v_name, p_owner_type, p_scope, v_business, p_discount_type, p_discount_value, p_service_scope,
            CASE WHEN p_service_scope = 'category' THEN p_category END, v_starts, p_ends_at, v_uid, v_uid)
    RETURNING id INTO v_id;
  ELSE
    UPDATE campaigns SET name = v_name, scope = p_scope, business_id = v_business,
      discount_type = p_discount_type, discount_value = p_discount_value, service_scope = p_service_scope,
      service_category_id = CASE WHEN p_service_scope = 'category' THEN p_category END,
      starts_at = v_starts, ends_at = p_ends_at, updated_by = v_uid
    WHERE id = p_id RETURNING id INTO v_id;
    DELETE FROM campaign_businesses WHERE campaign_id = v_id;
    DELETE FROM campaign_services WHERE campaign_id = v_id;
  END IF;

  IF p_scope = 'selected' THEN
    INSERT INTO campaign_businesses (campaign_id, business_id) SELECT v_id, x FROM unnest(v_businesses) x;
  END IF;
  IF p_service_scope = 'services' THEN
    INSERT INTO campaign_services (campaign_id, service_id) SELECT v_id, x FROM unnest(v_services) x;
  END IF;
  IF p_owner_type = 'platform' THEN
    -- Keep the first recorded price of every covered service (an edit never raises it).
    INSERT INTO campaign_price_basis (campaign_id, service_id, price)
    SELECT v_id, sv.id, sv.price FROM services sv
    WHERE p_scope = 'platform' OR sv.business_id = v_business
       OR (p_scope = 'selected' AND sv.business_id = ANY (v_businesses))
    ON CONFLICT (campaign_id, service_id) DO NOTHING;
  END IF;
  RETURN v_id;
END;
$$;
REVOKE EXECUTE ON FUNCTION private.write_campaign(text, uuid, text, uuid[], text, timestamptz, timestamptz, text, numeric, text, uuid, uuid[])
  FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.services_platform_price_basis()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = private, public AS $$
BEGIN
  INSERT INTO campaign_price_basis (campaign_id, service_id, price)
  SELECT c.id, NEW.id, NEW.price FROM campaigns c
  WHERE c.owner_type = 'platform' AND c.status = 'active' AND c.ends_at > now()
    AND (c.scope = 'platform' OR c.business_id = NEW.business_id
         OR (c.scope = 'selected' AND EXISTS (SELECT 1 FROM campaign_businesses cb
                                              WHERE cb.campaign_id = c.id AND cb.business_id = NEW.business_id)))
  ON CONFLICT (campaign_id, service_id) DO NOTHING;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION private.services_platform_price_basis() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS services_platform_price_basis ON public.services;
CREATE TRIGGER services_platform_price_basis AFTER INSERT OR UPDATE OF business_id ON public.services
  FOR EACH ROW EXECUTE FUNCTION private.services_platform_price_basis();

-- Business owner: campaigns for its own services only (funded by the business).
CREATE OR REPLACE FUNCTION private.save_campaign(
  p_business uuid, p_id uuid, p_name text, p_starts_at timestamptz, p_ends_at timestamptz,
  p_discount_type text, p_discount_value numeric, p_service_scope text,
  p_category uuid DEFAULT NULL, p_services uuid[] DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = private, public AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'VEYRA_AUTH_REQUIRED'; END IF;
  PERFORM private.assert_active_member();
  IF p_business IS NULL OR NOT private.owns_business(p_business) THEN RAISE EXCEPTION 'VEYRA_FORBIDDEN'; END IF;
  RETURN private.write_campaign('business', p_id, 'business', ARRAY[p_business], p_name, p_starts_at, p_ends_at,
                                p_discount_type, p_discount_value, p_service_scope, p_category, p_services);
END;
$$;

-- Rango admin: one business, selected businesses or the whole platform (funded by Rango).
CREATE OR REPLACE FUNCTION private.admin_save_campaign(
  p_id uuid, p_scope text, p_businesses uuid[], p_name text, p_starts_at timestamptz, p_ends_at timestamptz,
  p_discount_type text, p_discount_value numeric, p_service_scope text,
  p_category uuid DEFAULT NULL, p_services uuid[] DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = private, public AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'VEYRA_AUTH_REQUIRED'; END IF;
  PERFORM private.assert_active_member();
  IF NOT private.is_admin() THEN RAISE EXCEPTION 'VEYRA_FORBIDDEN'; END IF;
  RETURN private.write_campaign('platform', p_id, p_scope, p_businesses, p_name, p_starts_at, p_ends_at,
                                p_discount_type, p_discount_value, p_service_scope, p_category, p_services);
END;
$$;

-- Stop (or resume) a campaign. Owners only their own; admins any.
CREATE OR REPLACE FUNCTION private.set_campaign_status(p_id uuid, p_status text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = private, public AS $$
DECLARE
  v campaigns%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'VEYRA_AUTH_REQUIRED'; END IF;
  PERFORM private.assert_active_member();
  IF p_status NOT IN ('active', 'stopped') THEN RAISE EXCEPTION 'VEYRA_INVALID_INPUT'; END IF;
  SELECT * INTO v FROM campaigns WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'VEYRA_NOT_FOUND'; END IF;
  IF NOT (private.is_admin() OR (v.owner_type = 'business' AND private.owns_business(v.business_id))) THEN
    RAISE EXCEPTION 'VEYRA_FORBIDDEN';
  END IF;
  IF p_status = 'active' AND v.ends_at <= now() THEN RAISE EXCEPTION 'VEYRA_INVALID_STATE'; END IF;
  UPDATE campaigns SET status = p_status,
    stopped_at = CASE WHEN p_status = 'stopped' THEN now() END, updated_by = auth.uid()
  WHERE id = p_id;
END;
$$;

-- Admin: settle Rango's contribution for a platform campaign (never deducted automatically).
CREATE OR REPLACE FUNCTION private.admin_set_platform_discount_status(p_record uuid, p_status text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = private, public AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'VEYRA_AUTH_REQUIRED'; END IF;
  PERFORM private.assert_active_member();
  IF NOT private.is_admin() THEN RAISE EXCEPTION 'VEYRA_FORBIDDEN'; END IF;
  IF p_status NOT IN ('pending', 'settled') THEN RAISE EXCEPTION 'VEYRA_INVALID_INPUT'; END IF;
  UPDATE commission_records SET platform_discount_status = p_status
  WHERE id = p_record AND platform_discount_amount > 0;
  IF NOT FOUND THEN RAISE EXCEPTION 'VEYRA_NOT_FOUND'; END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.save_campaign(
  p_business uuid, p_id uuid, p_name text, p_starts_at timestamptz, p_ends_at timestamptz,
  p_discount_type text, p_discount_value numeric, p_service_scope text,
  p_category uuid DEFAULT NULL, p_services uuid[] DEFAULT NULL)
RETURNS uuid LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$
  SELECT private.save_campaign(p_business, p_id, p_name, p_starts_at, p_ends_at, p_discount_type, p_discount_value,
                               p_service_scope, p_category, p_services);
$$;
CREATE OR REPLACE FUNCTION public.admin_save_campaign(
  p_id uuid, p_scope text, p_businesses uuid[], p_name text, p_starts_at timestamptz, p_ends_at timestamptz,
  p_discount_type text, p_discount_value numeric, p_service_scope text,
  p_category uuid DEFAULT NULL, p_services uuid[] DEFAULT NULL)
RETURNS uuid LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$
  SELECT private.admin_save_campaign(p_id, p_scope, p_businesses, p_name, p_starts_at, p_ends_at, p_discount_type,
                                     p_discount_value, p_service_scope, p_category, p_services);
$$;
CREATE OR REPLACE FUNCTION public.set_campaign_status(p_id uuid, p_status text)
RETURNS void LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$ SELECT private.set_campaign_status(p_id, p_status); $$;
CREATE OR REPLACE FUNCTION public.admin_set_platform_discount_status(p_record uuid, p_status text)
RETURNS void LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$ SELECT private.admin_set_platform_discount_status(p_record, p_status); $$;

-- ---------------------------------------------------------------------------
-- 4. Randevu oluşturma: indirimli tutar + anlık görüntü
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.create_appointment(uuid, uuid, timestamptz, text);
DROP FUNCTION IF EXISTS public.create_appointment(uuid, uuid, timestamptz, text, numeric);
DROP FUNCTION IF EXISTS private.create_appointment(uuid, uuid, timestamptz, text);
DROP FUNCTION IF EXISTS private.create_appointment(uuid, uuid, timestamptz, text, numeric);

CREATE FUNCTION private.create_appointment(p_service uuid, p_employee uuid, p_starts_at timestamptz,
                                           p_note text DEFAULT '', p_expected_total numeric DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = private, public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_settings platform_settings%ROWTYPE;
  v_service services%ROWTYPE;
  v_business businesses%ROWTYPE;
  v_employee employees%ROWTYPE;
  v_best record;
  v_discount numeric(10,2);
  v_total numeric(10,2);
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
  SELECT * INTO v_business FROM businesses WHERE id = v_service.business_id AND status = 'approved';
  IF NOT FOUND THEN RAISE EXCEPTION 'VEYRA_NOT_FOUND'; END IF;
  -- Owner decision: demo businesses (no owner account) stay visible but take no bookings.
  IF v_business.owner_id IS NULL THEN RAISE EXCEPTION 'VEYRA_BOOKING_CLOSED'; END IF;
  SELECT * INTO v_employee FROM employees WHERE id = p_employee AND business_id = v_business.id AND is_active;
  IF NOT FOUND THEN RAISE EXCEPTION 'VEYRA_NOT_FOUND'; END IF;

  -- Server-side price: list price minus the single best campaign (never below 0).
  SELECT * INTO v_best FROM private.best_campaign(v_service.id, v_service.price, now());
  v_discount := coalesce(v_best.discount_amount, 0);
  v_total := v_service.price - v_discount;
  -- The customer approved a different total (campaign started, ended or changed meanwhile).
  IF p_expected_total IS NOT NULL AND round(p_expected_total, 2) <> v_total THEN
    RAISE EXCEPTION 'VEYRA_INVALID_STATE_PRICE_CHANGED';
  END IF;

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

  v_deposit := private.deposit_for(v_business.deposit_type, v_business.deposit_value, v_total);

  -- BL-02 / F04: same-day (Istanbul) bookings always wait for the owner's approval.
  v_same_day := (p_starts_at AT TIME ZONE 'Europe/Istanbul')::date = (now() AT TIME ZONE 'Europe/Istanbul')::date;
  v_status := CASE WHEN v_deposit > 0 THEN 'pending_payment'
                   WHEN v_business.auto_confirm AND NOT v_same_day THEN 'confirmed'
                   ELSE 'pending_approval' END;

  BEGIN
    INSERT INTO appointments (customer_id, business_id, service_id, employee_id, starts_at, ends_at, status,
      service_name, employee_name, duration_minutes, total_price, deposit_amount, remaining_amount, customer_note,
      cancellation_hours, list_price, discount_amount, campaign_id, campaign_name, campaign_funded_by, service_fee)
    VALUES (v_uid, v_business.id, v_service.id, v_employee.id, p_starts_at,
      p_starts_at + make_interval(mins => v_service.duration_minutes), v_status,
      v_service.name, v_employee.full_name, v_service.duration_minutes, v_total, v_deposit,
      v_total - v_deposit, coalesce(p_note, ''), v_business.cancellation_hours,
      v_service.price, v_discount, v_best.campaign_id, v_best.campaign_name,
      CASE WHEN v_best.campaign_id IS NOT NULL THEN v_best.funded_by END, 0)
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
$$;

CREATE FUNCTION public.create_appointment(p_service uuid, p_employee uuid, p_starts_at timestamptz,
                                          p_note text DEFAULT '', p_expected_total numeric DEFAULT NULL)
RETURNS uuid LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$
  SELECT private.create_appointment(p_service, p_employee, p_starts_at, p_note, p_expected_total);
$$;

-- ---------------------------------------------------------------------------
-- 5. Ödeme başlarken kampanyayı yeniden doğrulama
-- ---------------------------------------------------------------------------
-- Re-checks the campaign of a pending_payment booking against the list price snapshot.
-- Changes are written (and the sale consent dropped) so the caller must NOT raise afterwards.
-- Returns {changed, status, list_price, discount_amount, total_price, deposit_amount, remaining_amount,
--          service_fee, campaign_name}.
CREATE OR REPLACE FUNCTION private.reprice_pending_appointment(p_appointment uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = private, public AS $$
DECLARE
  v_appt appointments%ROWTYPE;
  v_business businesses%ROWTYPE;
  v_best record;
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
    v_list := coalesce(v_appt.list_price, v_appt.total_price + v_appt.discount_amount);
    -- Always one row (all NULL when nothing applies), so v_best is assigned on every path.
    SELECT bc.* INTO v_best FROM (SELECT 1) one
    LEFT JOIN LATERAL private.best_campaign(v_appt.service_id, v_list, now()) bc ON true;
    v_discount := coalesce(v_best.discount_amount, 0);
    v_total := v_list - v_discount;

    IF v_appt.service_id IS NULL THEN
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

-- Called by the payment page when it opens: the summary always shows server amounts.
CREATE OR REPLACE FUNCTION private.prepare_payment(p_appointment uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = private, public AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'VEYRA_AUTH_REQUIRED'; END IF;
  PERFORM private.assert_active_member();
  IF NOT EXISTS (SELECT 1 FROM appointments WHERE id = p_appointment AND customer_id = auth.uid()) THEN
    RAISE EXCEPTION 'VEYRA_NOT_FOUND';
  END IF;
  RETURN private.reprice_pending_appointment(p_appointment);
END;
$$;
CREATE OR REPLACE FUNCTION public.prepare_payment(p_appointment uuid)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$ SELECT private.prepare_payment(p_appointment); $$;

-- Test-mode payment: re-validates first; returns 'price_changed' instead of paying when the total moved.
DROP FUNCTION IF EXISTS public.pay_deposit(uuid, text, text);
DROP FUNCTION IF EXISTS public.pay_deposit(uuid, text, text, numeric);
DROP FUNCTION IF EXISTS private.pay_deposit(uuid, text, text);
DROP FUNCTION IF EXISTS private.pay_deposit(uuid, text, text, numeric);
DROP FUNCTION IF EXISTS public.pay_deposit(uuid, text, text, numeric, numeric);
DROP FUNCTION IF EXISTS private.pay_deposit(uuid, text, text, numeric, numeric);
CREATE FUNCTION private.pay_deposit(p_appointment uuid, p_card_last4 text, p_card_brand text,
                                    p_expected_deposit numeric DEFAULT NULL, p_expected_total numeric DEFAULT NULL)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = private, public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_settings platform_settings%ROWTYPE;
  v_appt appointments%ROWTYPE;
  v_business businesses%ROWTYPE;
  v_new_status text;
  v_quote jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'VEYRA_AUTH_REQUIRED'; END IF;
  PERFORM private.assert_active_member();
  SELECT * INTO v_settings FROM platform_settings WHERE id = 1;
  IF v_settings.payment_mode <> 'test' THEN RAISE EXCEPTION 'VEYRA_PROVIDER_REQUIRED'; END IF;
  IF p_card_last4 IS NULL OR p_card_last4 !~ '^[0-9]{4}$' THEN RAISE EXCEPTION 'VEYRA_INVALID_INPUT'; END IF;

  SELECT * INTO v_appt FROM appointments WHERE id = p_appointment AND customer_id = v_uid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'VEYRA_NOT_FOUND'; END IF;
  IF v_appt.status <> 'pending_payment' THEN RAISE EXCEPTION 'VEYRA_INVALID_STATE'; END IF;
  IF v_appt.created_at <= now() - make_interval(mins => v_settings.pending_payment_minutes) THEN
    PERFORM release_expired_holds(v_appt.employee_id);
    RAISE EXCEPTION 'VEYRA_PAYMENT_EXPIRED';
  END IF;

  v_quote := private.reprice_pending_appointment(v_appt.id);
  IF (v_quote ->> 'changed')::boolean THEN
    -- Became free: the booking is already settled; the old app then opens the confirmation page.
    IF v_quote ->> 'status' <> 'pending_payment' THEN RETURN v_quote ->> 'status'; END IF;
    RETURN 'price_changed';
  END IF;
  SELECT * INTO v_appt FROM appointments WHERE id = v_appt.id;
  IF (p_expected_deposit IS NOT NULL AND round(p_expected_deposit, 2) <> v_appt.deposit_amount)
     OR (p_expected_total IS NOT NULL AND round(p_expected_total, 2) <> v_appt.total_price) THEN
    RETURN 'price_changed';
  END IF;

  SELECT * INTO v_business FROM businesses WHERE id = v_appt.business_id;
  IF v_business.owner_id IS NULL THEN RAISE EXCEPTION 'VEYRA_BOOKING_CLOSED'; END IF;
  -- Same-day (Istanbul) bookings, decided at payment time, wait for the owner.
  v_new_status := CASE WHEN v_business.auto_confirm
                         AND (v_appt.starts_at AT TIME ZONE 'Europe/Istanbul')::date > (now() AT TIME ZONE 'Europe/Istanbul')::date
                       THEN 'confirmed' ELSE 'pending_approval' END;

  UPDATE payments SET status = 'paid', paid_at = now(), card_last4 = p_card_last4,
    card_brand = left(coalesce(p_card_brand, ''), 20),
    provider_payment_id = 'TEST-' || upper(substr(md5(random()::text), 1, 10))
  WHERE appointment_id = v_appt.id AND status = 'pending';

  UPDATE appointments SET status = v_new_status WHERE id = v_appt.id;
  UPDATE businesses SET booking_count = booking_count + 1 WHERE id = v_business.id;

  -- Test mode: no money is taken, so the message must not say so.
  PERFORM notify(v_uid, 'payment_confirmed', 'Test ödemesi kaydedildi',
    to_char(v_appt.deposit_amount, 'FM999G999D00') || ' ₺ kapora test modunda kaydedildi. Kartınızdan herhangi bir tahsilat yapılmadı.',
    '/randevularim');
  PERFORM notify(v_uid, 'appointment_confirmed',
    CASE WHEN v_new_status = 'confirmed' THEN 'Randevunuz onaylandı' ELSE 'Randevunuz işletme onayı bekliyor' END,
    v_business.name || ' - ' || v_appt.service_name || ', ' || to_char(v_appt.starts_at AT TIME ZONE 'Europe/Istanbul', 'DD.MM.YYYY HH24:MI'),
    '/randevularim');
  PERFORM notify(v_business.owner_id, 'new_booking',
    CASE WHEN v_new_status = 'confirmed' THEN 'Yeni randevu' ELSE 'Onay bekleyen yeni randevu' END,
    v_appt.service_name || ' - ' || v_appt.employee_name || ', ' || to_char(v_appt.starts_at AT TIME ZONE 'Europe/Istanbul', 'DD.MM.YYYY HH24:MI'),
    '/isletme/randevular');
  RETURN v_new_status;
END;
$$;
CREATE FUNCTION public.pay_deposit(p_appointment uuid, p_card_last4 text, p_card_brand text,
                                   p_expected_deposit numeric DEFAULT NULL, p_expected_total numeric DEFAULT NULL)
RETURNS text LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$
  SELECT private.pay_deposit(p_appointment, p_card_last4, p_card_brand, p_expected_deposit, p_expected_total);
$$;

-- PayTR order start: re-validates, records the price snapshot of the order.
DROP FUNCTION IF EXISTS public.paytr_begin_order(uuid, uuid, text);
DROP FUNCTION IF EXISTS public.paytr_begin_order(uuid, uuid, text, integer);
DROP FUNCTION IF EXISTS public.paytr_begin_order(uuid, uuid, text, integer, numeric);
CREATE FUNCTION public.paytr_begin_order(p_user uuid, p_appointment uuid, p_oid text, p_expected_kurus integer DEFAULT NULL,
                                         p_expected_total numeric DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = private, public AS $$
DECLARE
  v_settings platform_settings%ROWTYPE;
  v_profile profiles%ROWTYPE;
  v_appt appointments%ROWTYPE;
  v_payment payments%ROWTYPE;
  v_business businesses%ROWTYPE;
  v_left integer;
  v_amount integer;
  v_platform_paytr boolean;
  v_test_mode boolean;
  v_quote jsonb;
BEGIN
  SELECT * INTO v_settings FROM platform_settings WHERE id = 1;
  v_platform_paytr := v_settings.payment_mode = 'live' AND v_settings.payment_provider = 'paytr';
  IF NOT v_platform_paytr AND NOT EXISTS (SELECT 1 FROM paytr_testers WHERE user_id = p_user) THEN
    RAISE EXCEPTION 'VEYRA_PROVIDER_REQUIRED';
  END IF;
  -- Testers always pay in PayTR test mode unless the whole platform is on PayTR.
  v_test_mode := CASE WHEN v_platform_paytr THEN v_settings.paytr_test_mode ELSE true END;
  IF p_user IS NULL OR p_oid IS NULL OR p_oid !~ '^[A-Za-z0-9]{8,64}$' THEN RAISE EXCEPTION 'VEYRA_INVALID_INPUT'; END IF;

  SELECT * INTO v_profile FROM profiles WHERE id = p_user AND NOT is_suspended AND deleted_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'VEYRA_FORBIDDEN'; END IF;
  -- PayTR needs the payer's real name and phone; nothing is invented (checked before an order is recorded).
  IF coalesce(trim(v_profile.full_name), '') = '' OR coalesce(trim(v_profile.phone), '') = '' THEN
    RAISE EXCEPTION 'VEYRA_PROFILE_INCOMPLETE';
  END IF;

  SELECT * INTO v_appt FROM appointments WHERE id = p_appointment AND customer_id = p_user FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'VEYRA_NOT_FOUND'; END IF;
  IF v_appt.status IN ('pending_approval', 'confirmed') THEN RAISE EXCEPTION 'VEYRA_ALREADY_PAID'; END IF;
  IF v_appt.status <> 'pending_payment' THEN RAISE EXCEPTION 'VEYRA_INVALID_STATE'; END IF;

  v_left := floor(extract(epoch FROM (v_appt.created_at + make_interval(mins => v_settings.pending_payment_minutes) - now())))::integer;
  IF v_left <= 0 THEN RAISE EXCEPTION 'VEYRA_PAYMENT_EXPIRED'; END IF;
  -- Leave enough time for card entry and 3D Secure: PayTR's page then stays open for at least 3 minutes.
  IF v_left < 240 THEN RAISE EXCEPTION 'VEYRA_PAYMENT_TOO_LATE'; END IF;

  -- Campaign re-validation. A changed total is written but nothing is charged until the customer approves.
  v_quote := private.reprice_pending_appointment(v_appt.id);
  SELECT * INTO v_appt FROM appointments WHERE id = p_appointment;
  IF (v_quote ->> 'changed')::boolean
     OR (p_expected_kurus IS NOT NULL AND p_expected_kurus <> round(v_appt.deposit_amount * 100)::integer)
     OR (p_expected_total IS NOT NULL AND round(p_expected_total, 2) <> v_appt.total_price) THEN
    RETURN v_quote || jsonb_build_object('error', 'VEYRA_INVALID_STATE_PRICE_CHANGED');
  END IF;

  SELECT * INTO v_payment FROM payments
  WHERE appointment_id = v_appt.id AND status = 'pending' AND amount > 0 AND payment_type = 'deposit'
  ORDER BY created_at DESC LIMIT 1;
  IF NOT FOUND THEN RAISE EXCEPTION 'VEYRA_INVALID_STATE'; END IF;

  -- Double clicks / a page opened twice: one PayTR order at a time.
  IF EXISTS (SELECT 1 FROM paytr_orders WHERE appointment_id = v_appt.id AND status = 'started' AND created_at > now() - interval '20 seconds') THEN
    RAISE EXCEPTION 'VEYRA_PAYMENT_IN_PROGRESS';
  END IF;
  IF (SELECT count(*) FROM paytr_orders WHERE appointment_id = v_appt.id) >= 10 THEN RAISE EXCEPTION 'VEYRA_PAYMENT_ATTEMPTS'; END IF;

  SELECT * INTO v_business FROM businesses WHERE id = v_appt.business_id;
  IF v_business.owner_id IS NULL THEN RAISE EXCEPTION 'VEYRA_BOOKING_CLOSED'; END IF;

  v_amount := round(v_payment.amount * 100)::integer;
  -- PayTR accepts payments of at least 1 TL.
  IF v_amount < 100 THEN RAISE EXCEPTION 'VEYRA_PAYMENT_MIN_AMOUNT'; END IF;
  INSERT INTO paytr_orders (merchant_oid, payment_id, appointment_id, customer_id, amount_kurus, test_mode, price_snapshot)
  VALUES (p_oid, v_payment.id, v_appt.id, p_user, v_amount, v_test_mode,
    jsonb_build_object('list_price', v_appt.list_price, 'discount_amount', v_appt.discount_amount,
      'total_price', v_appt.total_price, 'deposit_amount', v_appt.deposit_amount,
      'remaining_amount', v_appt.remaining_amount, 'campaign_id', v_appt.campaign_id,
      'campaign_name', v_appt.campaign_name, 'campaign_funded_by', v_appt.campaign_funded_by,
      'service_fee', v_appt.service_fee,
      -- The consent the customer gave for these amounts (kept even if a later reprice replaces it).
      'consent', (SELECT to_jsonb(sc) FROM sale_consents sc WHERE sc.appointment_id = v_appt.id)));

  RETURN jsonb_build_object(
    'amount_kurus', v_amount,
    'test_mode', v_test_mode,
    'seconds_left', v_left,
    'full_name', coalesce(v_profile.full_name, ''),
    'email', coalesce(v_profile.email, ''),
    'phone', coalesce(v_profile.phone, ''),
    'address', concat_ws(', ', nullif(v_profile.district, ''), nullif(v_profile.city, '')),
    'item', left(v_business.name || ' - ' || v_appt.service_name || ' (kapora)', 200),
    'total_price', v_appt.total_price,
    'discount_amount', v_appt.discount_amount
  );
END;
$$;
REVOKE EXECUTE ON FUNCTION public.paytr_begin_order(uuid, uuid, text, integer, numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.paytr_begin_order(uuid, uuid, text, integer, numeric) TO service_role;

-- What the customer paid is what the booking keeps: pin the amounts of the paid order.
CREATE OR REPLACE FUNCTION private.apply_order_price_snapshot(p_oid text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = private, public AS $$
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

DO $$
DECLARE
  v_def text;
  v_old text := E'    UPDATE payments SET status = ''paid'', paid_at = now(), provider = ''paytr'', provider_payment_id = v_provider_id\n    WHERE id = v_payment.id;';
BEGIN
  v_def := pg_get_functiondef('public.paytr_apply_callback(text,boolean,integer,text,boolean)'::regprocedure);
  IF position(v_old IN v_def) = 0 THEN
    RAISE EXCEPTION 'paytr_apply_callback has an unexpected shape; patch it by hand';
  END IF;
  IF position('apply_order_price_snapshot' IN v_def) = 0 THEN
    v_def := replace(v_def, v_old,
      E'    PERFORM private.apply_order_price_snapshot(p_oid);\n'
      || E'    SELECT * INTO v_payment FROM payments WHERE id = v_payment.id;\n'
      || v_old);
    EXECUTE v_def;
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 6. Satış onayı ve komisyon kayıtlarında kampanya bilgisi
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.sale_consent_campaign_snapshot()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = private, public AS $$
BEGIN
  SELECT coalesce(a.list_price, a.total_price + a.discount_amount), a.discount_amount, a.campaign_name, a.service_fee
  INTO NEW.list_price, NEW.discount_amount, NEW.campaign_name, NEW.service_fee
  FROM appointments a WHERE a.id = NEW.appointment_id;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION private.sale_consent_campaign_snapshot() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS sale_consents_campaign_snapshot ON public.sale_consents;
CREATE TRIGGER sale_consents_campaign_snapshot BEFORE INSERT OR UPDATE ON public.sale_consents
  FOR EACH ROW EXECUTE FUNCTION private.sale_consent_campaign_snapshot();

-- Platform-funded discount: commission on the list price, Rango's share recorded as pending.
CREATE OR REPLACE FUNCTION private.commission_platform_campaign()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = private, public AS $$
DECLARE
  v_appt appointments%ROWTYPE;
BEGIN
  SELECT * INTO v_appt FROM appointments WHERE id = NEW.appointment_id;
  IF v_appt.campaign_funded_by = 'platform' AND v_appt.discount_amount > 0 THEN
    NEW.total_amount := v_appt.total_price + v_appt.discount_amount;
    NEW.commission_amount := round(NEW.total_amount * NEW.commission_rate / 100, 2);
    NEW.platform_discount_amount := v_appt.discount_amount;
    NEW.platform_discount_status := 'pending';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION private.commission_platform_campaign() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS commission_records_platform_campaign ON public.commission_records;
CREATE TRIGGER commission_records_platform_campaign BEFORE INSERT ON public.commission_records
  FOR EACH ROW EXECUTE FUNCTION private.commission_platform_campaign();

-- Booking settings a signed-out visitor needs to pick a service, employee and time
-- (platform_settings itself is readable only by signed-in users).
CREATE OR REPLACE FUNCTION public.public_booking_settings()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object('payment_mode', payment_mode, 'payment_provider', payment_provider,
    'max_booking_days', max_booking_days, 'min_lead_minutes', min_lead_minutes,
    'slot_interval_minutes', slot_interval_minutes, 'pending_payment_minutes', pending_payment_minutes)
  FROM platform_settings WHERE id = 1;
$$;
REVOKE EXECUTE ON FUNCTION public.public_booking_settings() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.public_booking_settings() TO anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 7. Yetkiler
-- ---------------------------------------------------------------------------
DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'save_campaign(uuid,uuid,text,timestamptz,timestamptz,text,numeric,text,uuid,uuid[])',
    'admin_save_campaign(uuid,text,uuid[],text,timestamptz,timestamptz,text,numeric,text,uuid,uuid[])',
    'set_campaign_status(uuid,text)',
    'admin_set_platform_discount_status(uuid,text)',
    'prepare_payment(uuid)',
    'create_appointment(uuid,uuid,timestamptz,text,numeric)',
    'pay_deposit(uuid,text,text,numeric,numeric)'] LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION private.%s FROM PUBLIC, anon', f);
    EXECUTE format('REVOKE EXECUTE ON FUNCTION public.%s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION private.%s TO authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO authenticated, service_role', f);
  END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';

/*
  Geri alma (sıra önemlidir; önce önceki create_appointment / pay_deposit / paytr_begin_order
  tanımlarını 20261114200000 ve 20261120113849 dosyalarından geri yükleyin):
    DROP TRIGGER commission_records_platform_campaign ON public.commission_records;
    DROP TRIGGER sale_consents_campaign_snapshot ON public.sale_consents;
    DROP FUNCTION public.prepare_payment(uuid), private.prepare_payment(uuid),
      public.save_campaign(...), public.admin_save_campaign(...), public.set_campaign_status(uuid,text),
      public.admin_set_platform_discount_status(uuid,text), public.business_service_prices(uuid);
    -- Sütunlar (appointments.list_price, discount_amount, campaign_*, service_fee; commission_records.platform_*;
    -- sale_consents.list_price, discount_amount, campaign_name, service_fee; paytr_orders.price_snapshot)
    -- veri kaybı olmaması için bırakılabilir.
    DROP TABLE public.campaign_services, public.campaign_businesses, public.campaigns;  -- campaign_id FK'leri önce düşürülmeli
*/
