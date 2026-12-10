/*
  # İşletmelerin yaptıkları işlerin fotoğrafları ("Çalışmalarımız")

  İşletme sahibi panelinden yaptığı işlerin fotoğraflarını ekler; onaylı işletmenin sayfasında
  "Çalışmalar" sekmesinde herkes görür. Genel galeri (businesses.gallery, en fazla 8 görsel)
  salonun kendisini tanıtır; bu tablo yapılan işleri gösterir.

  1. Tablo `business_works`: işletme, görsel adresi, isteğe bağlı kısa açıklama.
     - Görsel yalnızca işletmenin kendi `business-media/<işletme>/work-…` dosyası olabilir
       (dış adres ya da başka işletmenin dosyası kabul edilmez).
     - İşletme başına en fazla 30 fotoğraf (VEYRA_WORKS_LIMIT).
  2. RLS: onaylı işletmenin fotoğraflarını herkes okur; ekleme, açıklama düzenleme ve silme
     yalnızca işletme sahibi ve yöneticidir (yönetici: uygunsuz içeriği kaldırabilmek için).
  3. Yetkiler: sütun bazında. Eklenen satırın işletmesi ve görseli sonradan değiştirilemez.
*/

CREATE TABLE IF NOT EXISTS public.business_works (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  image_url text NOT NULL,
  caption text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT business_works_caption_length CHECK (char_length(caption) <= 80),
  CONSTRAINT business_works_image_in_own_folder CHECK (
    char_length(image_url) <= 2048
    AND image_url ~ ('^https://[A-Za-z0-9.-]+/storage/v1/object/public/business-media/' || business_id::text || '/work-[A-Za-z0-9-]+[.](jpg|png|webp)$')
  )
);

CREATE INDEX IF NOT EXISTS business_works_business_idx ON public.business_works (business_id, created_at DESC);

-- En fazla 30 fotoğraf. Aynı işletmeye eşzamanlı eklemeler sıraya girer, sınır aşılamaz.
CREATE OR REPLACE FUNCTION private.business_works_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('business_works:' || NEW.business_id::text, 0));
  IF (SELECT count(*) FROM public.business_works w WHERE w.business_id = NEW.business_id) >= 30 THEN
    RAISE EXCEPTION 'VEYRA_WORKS_LIMIT';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.business_works_limit() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS business_works_limit ON public.business_works;
CREATE TRIGGER business_works_limit BEFORE INSERT ON public.business_works
  FOR EACH ROW EXECUTE FUNCTION private.business_works_limit();

ALTER TABLE public.business_works ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "business_works_select" ON public.business_works;
CREATE POLICY "business_works_select" ON public.business_works FOR SELECT TO anon, authenticated
  USING (
    EXISTS (SELECT 1 FROM public.businesses b WHERE b.id = business_works.business_id AND b.status = 'approved')
    OR ((SELECT auth.role()) = 'authenticated' AND (private.owns_business(business_id) OR (SELECT private.is_admin())))
  );

DROP POLICY IF EXISTS "business_works_insert" ON public.business_works;
CREATE POLICY "business_works_insert" ON public.business_works FOR INSERT TO authenticated
  WITH CHECK (
    (((SELECT auth.jwt()) ->> 'is_anonymous')::boolean IS NOT TRUE)
    AND (private.owns_business(business_id) OR (SELECT private.is_admin()))
  );

DROP POLICY IF EXISTS "business_works_update" ON public.business_works;
CREATE POLICY "business_works_update" ON public.business_works FOR UPDATE TO authenticated
  USING (
    (((SELECT auth.jwt()) ->> 'is_anonymous')::boolean IS NOT TRUE)
    AND (private.owns_business(business_id) OR (SELECT private.is_admin()))
  )
  WITH CHECK (
    (((SELECT auth.jwt()) ->> 'is_anonymous')::boolean IS NOT TRUE)
    AND (private.owns_business(business_id) OR (SELECT private.is_admin()))
  );

DROP POLICY IF EXISTS "business_works_delete" ON public.business_works;
CREATE POLICY "business_works_delete" ON public.business_works FOR DELETE TO authenticated
  USING (
    (((SELECT auth.jwt()) ->> 'is_anonymous')::boolean IS NOT TRUE)
    AND (private.owns_business(business_id) OR (SELECT private.is_admin()))
  );

REVOKE ALL ON public.business_works FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.business_works TO anon, authenticated;
GRANT INSERT (business_id, image_url, caption), UPDATE (caption), DELETE ON public.business_works TO authenticated;
