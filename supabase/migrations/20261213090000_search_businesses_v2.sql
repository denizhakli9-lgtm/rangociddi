/*
  # Arama v2: aranan hizmetin fiyatı, gerçek müsaitlik, örnek/deneme işletmeleri

  Müşteri testinde görülen sorunlar (İzmir, "Saç kesimi" araması):
  - Kartta işletmenin en ucuz hizmeti (Sakal Kesimi ₺350) görünüyordu; saç kesimi ₺550.
  - "₺500 ve altı" filtresi işletmenin en ucuz hizmetine bakıyordu, saç kesimi ₺550 olan işletme listelendi.
  - Örnek (sahipsiz) işletmeler ve deneme işletmeleri arama sonuçlarındaydı.
  - "Bugün müsait" yalnızca çalışma saatine bakıyordu; günü tamamen dolu işletme de "müsait" görünüyordu.

  1. private.search_fold(text): Türkçe büyük/küçük harf ve aksan farkını yok sayan arama anahtarı
     (istemcideki foldSearch ile aynı kural: "SAÇ KESİMİ", "sac kesimi" → "sac kesimi").
     Bütün metin eşleşmeleri (işletme adı, semt, açıklama, kategori, hizmet adı) bununla yapılır.

  2. search_businesses 13 → 17 parametre (yeni parametrelerin hepsinin varsayılanı var; eski uygulama
     sürümlerinin 12/13 adlı parametreli çağrıları aynen çalışır). Eski 13 parametreli sürümler silinir:
     aynı adlı parametreleri kabul eden iki sürüm PostgREST'te "belirsiz çağrı" hatası verir.
     - Aranan hizmet: sorgu bir hizmetin adında geçiyorsa, `business` jsonb'sine o hizmet eklenir
       (match_service_id, match_service, match_price). Birden fazla hizmet eşleşirse önce fiyat sınırına
       uyan, sonra randevuya açık (aktif uzmanı olan), sonra adı tam eşleşen, sonra adı sorguyla başlayan,
       sonra en ucuz olan seçilir.
     - Fiyat filtresi ve "En uygun fiyat" sıralaması bu hizmetin fiyatına bakar; eşleşen hizmet yoksa
       (ad/semt/kategori araması ya da sorgusuz) işletmenin en düşük hizmet fiyatına.
     - Yalnızca randevu alınabilecek işletmeler listelenir: sahibi olan (örnek işletmeler hariç) ve en az
       bir aktif hizmeti olan. Deneme işletmeleri (src/lib/seo/config.ts TEST_BUSINESS_SLUGS) listelenmez;
       App Store incelemesi için "Rango Demo Kuaför", içinde "demo" geçen bir aramayla bulunur.
     - "Bugün müsait" (p_available_today) artık gerçek boş saate bakar (get_available_slots).
     - Tarih/saat aralığı: p_free_from..p_free_to (İstanbul günü, dahil; en çok 7 gün) ve isteğe bağlı
       p_free_time_from..p_free_time_to (randevunun başlangıç saati, [başlangıç, bitiş)). Yalnızca bu
       aralıkta boş saati olan işletmeler döner; sayfalama ve toplam sayı doğru kalır.
     - categories nesnesine `sector` eklendi (kartlar sektör rengini buradan alır).

  3. private.business_first_slot + public.first_free_slots: bir işletmenin (en çok 50 işletme, 7 gün)
     ilk boş randevu saati. Saatler get_available_slots'tan gelir, yani create_appointment'ın kabul
     edeceği saatlerdir. Aranan hizmet verilirse yalnızca o hizmete bakılır (randevuya kapalıysa "boş saat
     yok" döner, başka hizmetin saati gösterilmez); verilmezse her aktif uzmanın en kısa hizmetine (en çok 6).
     Boş saat yoksa slot_start NULL döner ("randevu alınabilir ama bu aralıkta dolu").

  Fiyatlar liste fiyatıdır (services.price), min_price ve ana sayfadaki "bugün" fiyatı gibi.
  Tekrar çalıştırılabilir. Geri alma: dosyanın sonundaki yorum bloğu.
*/

-- ---------------------------------------------------------------- 1. arama anahtarı
CREATE OR REPLACE FUNCTION private.search_fold(p text)
RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE
SET search_path TO ''
AS $$
  SELECT btrim(regexp_replace(lower(regexp_replace(normalize(translate(coalesce(p, ''), 'ı', 'i'), NFD), '[̀-ͯ]', '', 'g')), '\s+', ' ', 'g'));
$$;
REVOKE ALL ON FUNCTION private.search_fold(text) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------- 3a. bir işletmenin ilk boş saati
CREATE OR REPLACE FUNCTION private.business_first_slot(
  p_business uuid,
  p_from date,
  p_to date,
  p_time_from time DEFAULT NULL,
  p_time_to time DEFAULT NULL,
  p_service uuid DEFAULT NULL)
RETURNS TABLE(slot_start timestamptz, slots timestamptz[], service_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO ''
COST 1000 ROWS 1
AS $$
#variable_conflict use_column
DECLARE
  v_today date := (now() AT TIME ZONE 'Europe/Istanbul')::date;
  v_max int;
  v_from date;
  v_to date;
  v_day date;
  v_probe uuid[];
  v_svc uuid;
  v_list timestamptz[];
  v_best timestamptz[];
  v_best_svc uuid;
BEGIN
  SELECT ps.max_booking_days INTO v_max FROM public.platform_settings ps WHERE ps.id = 1;
  v_from := greatest(coalesce(p_from, v_today), v_today);
  v_to := least(coalesce(p_to, v_from), v_from + 6, v_today + coalesce(v_max, 60));
  IF v_to < v_from OR (p_time_from IS NOT NULL AND p_time_to IS NOT NULL AND p_time_to <= p_time_from) THEN
    RETURN;
  END IF;

  -- Bakılacak hizmetler: verilen hizmet (bu işletmenin, aktif ve en az bir aktif uzmanı olan).
  -- Örnek (sahipsiz) ya da onaylanmamış işletme için hiçbiri.
  SELECT ARRAY[s.id] INTO v_probe
  FROM public.services s JOIN public.businesses b ON b.id = s.business_id
  WHERE s.id = p_service AND s.business_id = p_business AND s.is_active
    AND b.status = 'approved' AND b.owner_id IS NOT NULL
    AND EXISTS (SELECT 1 FROM public.employee_services es JOIN public.employees e ON e.id = es.employee_id
                WHERE es.service_id = s.id AND e.is_active);
  -- Aranan hizmet bu işletmenin ama şu an randevuya kapalı (pasif ya da uzmanı yok): başka bir hizmetin
  -- saati onun yerine gösterilmez, "bu aralıkta boş saat yok" döner.
  IF v_probe IS NULL AND p_service IS NOT NULL AND EXISTS (
       SELECT 1 FROM public.services s JOIN public.businesses b ON b.id = s.business_id
       WHERE s.id = p_service AND s.business_id = p_business
         AND b.status = 'approved' AND b.owner_id IS NOT NULL) THEN
    slot_start := NULL;
    slots := NULL;
    service_id := p_service;
    RETURN NEXT;
    RETURN;
  END IF;
  -- Hizmet verilmediyse: her aktif uzmanın en kısa aktif hizmeti (en çok 6). Böylece kısa hizmetleri
  -- yapan tek uzman dolu ya da izinliyken işletme "dolu" sayılmaz; diğer uzmanların saatleri de bakılır.
  IF v_probe IS NULL THEN
    SELECT (array_agg(x.sid ORDER BY x.duration_minutes, x.sort_order, x.sid))[1:6] INTO v_probe
    FROM (
      SELECT DISTINCT ON (y.sid) y.sid, y.duration_minutes, y.sort_order
      FROM (
        SELECT DISTINCT ON (e.id) s.id AS sid, s.duration_minutes, s.sort_order
        FROM public.employees e
        JOIN public.employee_services es ON es.employee_id = e.id
        JOIN public.services s ON s.id = es.service_id
        JOIN public.businesses b ON b.id = s.business_id
        WHERE e.business_id = p_business AND e.is_active
          AND s.business_id = p_business AND s.is_active
          AND b.status = 'approved' AND b.owner_id IS NOT NULL
        ORDER BY e.id, s.duration_minutes, s.sort_order, s.id
      ) y
      ORDER BY y.sid
    ) x;
  END IF;
  IF v_probe IS NULL THEN
    RETURN;
  END IF;

  v_day := v_from;
  WHILE v_day <= v_to LOOP
    IF EXISTS (SELECT 1 FROM public.working_hours w
               WHERE w.business_id = p_business AND w.weekday = extract(isodow FROM v_day)::int AND NOT w.is_closed) THEN
      v_best := NULL;
      FOREACH v_svc IN ARRAY v_probe LOOP
        SELECT array_agg(DISTINCT g.slot_start ORDER BY g.slot_start) INTO v_list
        FROM private.get_available_slots(v_svc, NULL, v_day, NULL) g
        WHERE (p_time_from IS NULL OR (g.slot_start AT TIME ZONE 'Europe/Istanbul')::time >= p_time_from)
          AND (p_time_to IS NULL OR (g.slot_start AT TIME ZONE 'Europe/Istanbul')::time < p_time_to);
        IF v_list IS NOT NULL AND (v_best IS NULL OR v_list[1] < v_best[1]) THEN
          v_best := v_list;
          v_best_svc := v_svc;
        END IF;
      END LOOP;
      IF v_best IS NOT NULL THEN
        slot_start := v_best[1];
        slots := v_best[1:3];
        service_id := v_best_svc;
        RETURN NEXT;
        RETURN;
      END IF;
    END IF;
    v_day := v_day + 1;
  END LOOP;

  -- Randevu alınabilir ama bu aralıkta boş saat yok.
  slot_start := NULL;
  slots := NULL;
  service_id := v_probe[1];
  RETURN NEXT;
END;
$$;
REVOKE ALL ON FUNCTION private.business_first_slot(uuid, date, date, time, time, uuid) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------- 3b. işletme listesi için ilk boş saatler
-- today_open: randevular hiç sayılmasa bugün hâlâ bir randevu başlatılabilir miydi (çalışma saati, en erken
-- rezervasyon süresi, hizmetin süresi ve saat aralığı). Kart "Bugün dolu" demeden önce buna bakar: akşam
-- kapanışa az kala ya da kapalı günde boş saat yoksa işletme dolu değildir, sadece bugün için geç kalınmıştır.
-- Dönüş tipi değiştiği için önceki sürüm (varsa) silinir.
DROP FUNCTION IF EXISTS public.first_free_slots(uuid[], date, integer, time, time, uuid[]);
DROP FUNCTION IF EXISTS private.first_free_slots(uuid[], date, integer, time, time, uuid[]);
CREATE FUNCTION private.first_free_slots(
  p_businesses uuid[],
  p_from date DEFAULT NULL,
  p_days integer DEFAULT 7,
  p_time_from time DEFAULT NULL,
  p_time_to time DEFAULT NULL,
  p_services uuid[] DEFAULT NULL)
RETURNS TABLE(business_id uuid, slot_start timestamptz, slots timestamptz[], service_id uuid, service_name text, price numeric, duration_minutes integer, today_open boolean)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO ''
AS $$
  WITH ids AS (
    SELECT DISTINCT u.id FROM unnest(p_businesses[1:50]) u(id) WHERE u.id IS NOT NULL
  ),
  win AS (
    SELECT t.today, greatest(coalesce(p_from, t.today), t.today) AS d0, least(greatest(coalesce(p_days, 7), 1), 7) AS n
    FROM (SELECT (now() AT TIME ZONE 'Europe/Istanbul')::date AS today) t
  )
  SELECT i.id, f.slot_start, f.slots, f.service_id, s.name, s.price, s.duration_minutes, coalesce(td.ok, false)
  FROM ids i
  CROSS JOIN win
  LEFT JOIN LATERAL (
    SELECT ps.id FROM public.services ps WHERE ps.business_id = i.id AND ps.id = ANY (coalesce(p_services, '{}'::uuid[])) LIMIT 1
  ) pref ON true
  CROSS JOIN LATERAL private.business_first_slot(i.id, win.d0, win.d0 + win.n - 1, p_time_from, p_time_to, pref.id) f
  JOIN public.services s ON s.id = f.service_id
  LEFT JOIN LATERAL (
    -- Bugünün son başlangıç saati (get_available_slots ile aynı kural: açılıştan itibaren saat aralığı kadar
    -- adımlar, hizmet kapanıştan önce biter, mola ile çakışan başlangıç yok) şu an + en erken rezervasyon
    -- süresinden sonra mı? Hiçbir başlangıç kalmıyorsa (hepsi molada) NULL → false.
    SELECT ((win.today + make_interval(mins => (
               SELECT max(g.t) FROM generate_series(o.m, c.m - d.m, st.step) g(t)
               WHERE w.break_start IS NULL OR w.break_end IS NULL
                  OR NOT (g.t < (extract(epoch FROM w.break_end) / 60)::int AND g.t + d.m > (extract(epoch FROM w.break_start) / 60)::int)
             ))) AT TIME ZONE 'Europe/Istanbul')
             >= now() + make_interval(mins => ps.min_lead_minutes) AS ok
    FROM public.working_hours w
    CROSS JOIN public.platform_settings ps
    CROSS JOIN LATERAL (SELECT greatest(coalesce(ps.slot_interval_minutes, 30), 1) AS step) st
    CROSS JOIN LATERAL (SELECT (extract(epoch FROM w.open_time) / 60)::int AS m) o
    CROSS JOIN LATERAL (SELECT (extract(epoch FROM w.close_time) / 60)::int AS m) c
    CROSS JOIN LATERAL (
      SELECT CASE WHEN pref.id IS NOT NULL THEN s.duration_minutes ELSE (
        SELECT min(sv.duration_minutes) FROM public.services sv
        WHERE sv.business_id = i.id AND sv.is_active
          AND EXISTS (SELECT 1 FROM public.employee_services es JOIN public.employees e ON e.id = es.employee_id
                      WHERE es.service_id = sv.id AND e.is_active)) END AS m
    ) d
    WHERE ps.id = 1 AND w.business_id = i.id AND w.weekday = extract(isodow FROM win.today)::int
      AND NOT w.is_closed AND d.m IS NOT NULL AND c.m - d.m >= o.m
  ) td ON true;
$$;
REVOKE ALL ON FUNCTION private.first_free_slots(uuid[], date, integer, time, time, uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.first_free_slots(uuid[], date, integer, time, time, uuid[]) TO anon, authenticated, service_role;

CREATE FUNCTION public.first_free_slots(
  p_businesses uuid[],
  p_from date DEFAULT NULL,
  p_days integer DEFAULT 7,
  p_time_from time DEFAULT NULL,
  p_time_to time DEFAULT NULL,
  p_services uuid[] DEFAULT NULL)
RETURNS TABLE(business_id uuid, slot_start timestamptz, slots timestamptz[], service_id uuid, service_name text, price numeric, duration_minutes integer, today_open boolean)
LANGUAGE sql STABLE
SET search_path TO ''
AS $$ SELECT * FROM private.first_free_slots(p_businesses, p_from, p_days, p_time_from, p_time_to, p_services); $$;
REVOKE ALL ON FUNCTION public.first_free_slots(uuid[], date, integer, time, time, uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.first_free_slots(uuid[], date, integer, time, time, uuid[]) TO anon, authenticated, service_role;

-- ---------------------------------------------------------------- 2. arama
CREATE OR REPLACE FUNCTION private.search_businesses(
  p_lat double precision DEFAULT NULL::double precision,
  p_lng double precision DEFAULT NULL::double precision,
  p_category text DEFAULT NULL::text,
  p_query text DEFAULT NULL::text,
  p_max_price numeric DEFAULT NULL::numeric,
  p_min_rating numeric DEFAULT NULL::numeric,
  p_gender text DEFAULT NULL::text,
  p_available_today boolean DEFAULT false,
  p_featured boolean DEFAULT false,
  p_sort text DEFAULT 'mesafe'::text,
  p_limit integer DEFAULT 24,
  p_offset integer DEFAULT 0,
  p_city text DEFAULT NULL::text,
  p_free_from date DEFAULT NULL::date,
  p_free_to date DEFAULT NULL::date,
  p_free_time_from time DEFAULT NULL::time,
  p_free_time_to time DEFAULT NULL::time)
RETURNS TABLE(business jsonb, distance_km double precision, total_count bigint)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
WITH params AS (
SELECT
(now() AT TIME ZONE 'Europe/Istanbul') AS local_ts,
f.q,
CASE WHEN f.q = '' THEN NULL
ELSE '%' || replace(replace(replace(f.q, '\', '\\'), '%', '\%'), '_', '\_') || '%'
END AS pattern
FROM (SELECT private.search_fold(p_query) AS q) f
),
base AS (
SELECT
b AS biz,
c.name AS cat_name, c.slug AS cat_slug, c.icon AS cat_icon, c.sector AS cat_sector,
m.id AS match_id, m.name AS match_name, m.price AS match_price,
CASE WHEN p_lat IS NOT NULL AND p_lng IS NOT NULL AND b.latitude IS NOT NULL AND b.longitude IS NOT NULL THEN
6371 * 2 * asin(sqrt(
power(sin(radians(b.latitude - p_lat) / 2), 2) +
cos(radians(p_lat)) * cos(radians(b.latitude)) * power(sin(radians(b.longitude - p_lng) / 2), 2)
))
END AS dist
FROM public.businesses b
LEFT JOIN public.categories c ON c.id = b.category_id
CROSS JOIN params pr
LEFT JOIN LATERAL (
SELECT s.id, s.name, s.price
FROM public.services s
WHERE pr.pattern IS NOT NULL AND s.business_id = b.id AND s.is_active
AND private.search_fold(s.name) LIKE pr.pattern
ORDER BY
(coalesce(p_max_price, 0) > 0 AND s.price > p_max_price),
-- Randevuya açık (aktif uzmanı olan) hizmet önce: uzmanı atanmamış bir hizmet yalnızca başka eşleşen yoksa
-- seçilir (o zaman ilk boş saat "boş saat yok" der ve tarih filtresi işletmeyi listelemez).
NOT EXISTS (SELECT 1 FROM public.employee_services es JOIN public.employees e ON e.id = es.employee_id
            WHERE es.service_id = s.id AND e.is_active),
(private.search_fold(s.name) = pr.q) DESC,
(private.search_fold(s.name) LIKE substr(pr.pattern, 2)) DESC,
s.price, s.sort_order, s.created_at, s.id
LIMIT 1
) m ON true
WHERE b.status = 'approved'
AND b.owner_id IS NOT NULL
AND EXISTS (SELECT 1 FROM public.services s0 WHERE s0.business_id = b.id AND s0.is_active)
AND (b.slug NOT IN ('black-blade', 'rango-demo-kuafor')
OR (pr.q LIKE '%demo%' AND private.search_fold(b.name) LIKE pr.pattern))
AND (nullif(btrim(p_city), '') IS NULL OR b.city = btrim(p_city))
AND (p_category IS NULL OR c.slug = p_category OR EXISTS (SELECT 1 FROM public.categories ce WHERE ce.slug = p_category AND ce.id = ANY (b.extra_category_ids)))
AND (coalesce(p_max_price, 0) <= 0 OR coalesce(m.price, nullif(b.min_price, 0)) <= p_max_price)
AND (coalesce(p_min_rating, 0) <= 0 OR (b.review_count > 0 AND b.rating_avg >= p_min_rating))
AND (p_gender IS NULL OR b.gender_focus = p_gender OR b.gender_focus = 'unisex')
AND (NOT coalesce(p_featured, false) OR b.is_featured)
AND (pr.pattern IS NULL
OR m.id IS NOT NULL
OR private.search_fold(b.name) LIKE pr.pattern
OR private.search_fold(b.district) LIKE pr.pattern
OR private.search_fold(b.description) LIKE pr.pattern
OR private.search_fold(c.name) LIKE pr.pattern
OR EXISTS (SELECT 1 FROM public.categories ce WHERE ce.id = ANY (b.extra_category_ids) AND private.search_fold(ce.name) LIKE pr.pattern))
AND (NOT coalesce(p_available_today, false) OR EXISTS (
SELECT 1 FROM private.business_first_slot(b.id, pr.local_ts::date, pr.local_ts::date, NULL, NULL, m.id) fs
WHERE fs.slot_start IS NOT NULL))
AND (p_free_from IS NULL OR EXISTS (
SELECT 1 FROM private.business_first_slot(b.id, p_free_from, coalesce(p_free_to, p_free_from), p_free_time_from, p_free_time_to, m.id) fw
WHERE fw.slot_start IS NOT NULL))
)
SELECT
(to_jsonb(biz) - 'phone' - 'email') || jsonb_build_object(
'categories', CASE WHEN cat_slug IS NULL THEN NULL
ELSE jsonb_build_object('name', cat_name, 'slug', cat_slug, 'icon', cat_icon, 'sector', cat_sector) END,
'match_service_id', match_id,
'match_service', match_name,
'match_price', match_price),
dist,
count(*) OVER ()
FROM base
ORDER BY
CASE WHEN p_sort = 'populer' THEN -((biz).booking_count + (biz).review_count * 3) END,
CASE WHEN p_sort = 'puan' THEN -(biz).rating_avg END,
CASE WHEN p_sort = 'puan' THEN -(biz).review_count END,
CASE WHEN p_sort = 'fiyat' THEN coalesce(match_price, nullif((biz).min_price, 0)) END NULLS LAST,
dist NULLS LAST,
(biz).created_at DESC,
(biz).id
LIMIT least(greatest(coalesce(p_limit, 24), 1), 50)
OFFSET greatest(coalesce(p_offset, 0), 0);
$function$;

DROP FUNCTION IF EXISTS public.search_businesses(double precision, double precision, text, text, numeric, numeric, text, boolean, boolean, text, integer, integer, text);
DROP FUNCTION IF EXISTS private.search_businesses(double precision, double precision, text, text, numeric, numeric, text, boolean, boolean, text, integer, integer, text);

REVOKE ALL ON FUNCTION private.search_businesses(double precision, double precision, text, text, numeric, numeric, text, boolean, boolean, text, integer, integer, text, date, date, time, time) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.search_businesses(double precision, double precision, text, text, numeric, numeric, text, boolean, boolean, text, integer, integer, text, date, date, time, time) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.search_businesses(
  p_lat double precision DEFAULT NULL::double precision,
  p_lng double precision DEFAULT NULL::double precision,
  p_category text DEFAULT NULL::text,
  p_query text DEFAULT NULL::text,
  p_max_price numeric DEFAULT NULL::numeric,
  p_min_rating numeric DEFAULT NULL::numeric,
  p_gender text DEFAULT NULL::text,
  p_available_today boolean DEFAULT false,
  p_featured boolean DEFAULT false,
  p_sort text DEFAULT 'mesafe'::text,
  p_limit integer DEFAULT 24,
  p_offset integer DEFAULT 0,
  p_city text DEFAULT NULL::text,
  p_free_from date DEFAULT NULL::date,
  p_free_to date DEFAULT NULL::date,
  p_free_time_from time DEFAULT NULL::time,
  p_free_time_to time DEFAULT NULL::time)
RETURNS TABLE(business jsonb, distance_km double precision, total_count bigint)
LANGUAGE sql STABLE
SET search_path TO ''
AS $function$
SELECT * FROM private.search_businesses(p_lat, p_lng, p_category, p_query, p_max_price, p_min_rating, p_gender, p_available_today, p_featured, p_sort, p_limit, p_offset, p_city, p_free_from, p_free_to, p_free_time_from, p_free_time_to);
$function$;
REVOKE ALL ON FUNCTION public.search_businesses(double precision, double precision, text, text, numeric, numeric, text, boolean, boolean, text, integer, integer, text, date, date, time, time) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.search_businesses(double precision, double precision, text, text, numeric, numeric, text, boolean, boolean, text, integer, integer, text, date, date, time, time) TO anon, authenticated, service_role;

NOTIFY pgrst, 'reload schema';

/*
  Geri alma (sıra önemli):
    1. 20261212120000_search_businesses_city.sql sonrasındaki 13 parametreli private.search_businesses'ı
       aşağıdaki tanımla yeniden oluşturun, GRANT'ları ve public sarmalayıcıyı o dosyadaki gibi kurun.
    2. DROP FUNCTION public.search_businesses(... 17 parametre), private.search_businesses(... 17 parametre);
    3. DROP FUNCTION public.first_free_slots(uuid[], date, integer, time, time, uuid[]),
                     private.first_free_slots(uuid[], date, integer, time, time, uuid[]),
                     private.business_first_slot(uuid, date, date, time, time, uuid),
                     private.search_fold(text);
    4. NOTIFY pgrst, 'reload schema';

  Uygulamadan önceki canlı tanım (12 Aralık 2026, pg_get_functiondef):

  CREATE OR REPLACE FUNCTION private.search_businesses(p_lat double precision DEFAULT NULL::double precision, p_lng double precision DEFAULT NULL::double precision, p_category text DEFAULT NULL::text, p_query text DEFAULT NULL::text, p_max_price numeric DEFAULT NULL::numeric, p_min_rating numeric DEFAULT NULL::numeric, p_gender text DEFAULT NULL::text, p_available_today boolean DEFAULT false, p_featured boolean DEFAULT false, p_sort text DEFAULT 'mesafe'::text, p_limit integer DEFAULT 24, p_offset integer DEFAULT 0, p_city text DEFAULT NULL::text)
   RETURNS TABLE(business jsonb, distance_km double precision, total_count bigint)
   LANGUAGE sql
   STABLE SECURITY DEFINER
   SET search_path TO ''
  AS $function$
  WITH params AS (
  SELECT
  (now() AT TIME ZONE 'Europe/Istanbul') AS local_ts,
  CASE WHEN nullif(btrim(p_query), '') IS NULL THEN NULL
  ELSE '%' || replace(replace(replace(btrim(p_query), '\', '\\'), '%', '\%'), '_', '\_') || '%'
  END AS pattern
  ),
  base AS (
  SELECT
  b AS biz,
  c.name AS cat_name, c.slug AS cat_slug, c.icon AS cat_icon,
  CASE WHEN p_lat IS NOT NULL AND p_lng IS NOT NULL AND b.latitude IS NOT NULL AND b.longitude IS NOT NULL THEN
  6371 * 2 * asin(sqrt(
  power(sin(radians(b.latitude - p_lat) / 2), 2) +
  cos(radians(p_lat)) * cos(radians(b.latitude)) * power(sin(radians(b.longitude - p_lng) / 2), 2)
  ))
  END AS dist
  FROM public.businesses b
  LEFT JOIN public.categories c ON c.id = b.category_id
  CROSS JOIN params pr
  WHERE b.status = 'approved'
  AND (nullif(btrim(p_city), '') IS NULL OR b.city = btrim(p_city))
  AND (p_category IS NULL OR c.slug = p_category OR EXISTS (SELECT 1 FROM public.categories ce WHERE ce.slug = p_category AND ce.id = ANY (b.extra_category_ids)))
  AND (coalesce(p_max_price, 0) <= 0 OR b.min_price <= p_max_price)
  AND (coalesce(p_min_rating, 0) <= 0 OR (b.review_count > 0 AND b.rating_avg >= p_min_rating))
  AND (p_gender IS NULL OR b.gender_focus = p_gender OR b.gender_focus = 'unisex')
  AND (NOT coalesce(p_featured, false) OR b.is_featured)
  AND (NOT coalesce(p_available_today, false) OR EXISTS (
  SELECT 1 FROM public.working_hours w
  WHERE w.business_id = b.id
  AND w.weekday = extract(isodow FROM pr.local_ts)
  AND NOT w.is_closed
  AND extract(hour FROM pr.local_ts) * 60 + extract(minute FROM pr.local_ts) + 60
  < extract(hour FROM w.close_time) * 60 + extract(minute FROM w.close_time)
  ))
  AND (pr.pattern IS NULL
  OR b.name ILIKE pr.pattern
  OR b.district ILIKE pr.pattern
  OR b.description ILIKE pr.pattern
  OR c.name ILIKE pr.pattern
  OR EXISTS (SELECT 1 FROM public.categories ce WHERE ce.id = ANY (b.extra_category_ids) AND ce.name ILIKE pr.pattern)
  OR EXISTS (
  SELECT 1 FROM public.services s
  WHERE s.business_id = b.id AND s.is_active AND s.name ILIKE pr.pattern
  ))
  )
  SELECT
  (to_jsonb(biz) - 'phone' - 'email') || jsonb_build_object('categories',
  CASE WHEN cat_slug IS NULL THEN NULL
  ELSE jsonb_build_object('name', cat_name, 'slug', cat_slug, 'icon', cat_icon) END),
  dist,
  count(*) OVER ()
  FROM base
  ORDER BY
  CASE WHEN p_sort = 'populer' THEN -((biz).booking_count + (biz).review_count * 3) END,
  CASE WHEN p_sort = 'puan' THEN -(biz).rating_avg END,
  CASE WHEN p_sort = 'puan' THEN -(biz).review_count END,
  CASE WHEN p_sort = 'fiyat' THEN (biz).min_price END,
  dist NULLS LAST,
  (biz).created_at DESC,
  (biz).id
  LIMIT least(greatest(coalesce(p_limit, 24), 1), 50)
  OFFSET greatest(coalesce(p_offset, 0), 0);
  $function$
*/
