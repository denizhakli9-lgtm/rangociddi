/*
  # İşletme profilinde hizmet kategorileri

  1. Yeni tablo `public.service_categories`
     - Bir işletmenin kendi hizmet başlıkları (ör. "Saç Boyama", "Manikür").
     - Platformun işletme kategorilerinden (`public.categories`) ayrıdır.
     - Herkes okuyabilir (profil herkese açık). Yazma yalnızca aşağıdaki RPC'lerle yapılır.
  2. `services.category_id` (nullable, ON DELETE SET NULL)
     - Kategori silinince hizmet silinmez; "Diğer hizmetler" altına düşer ve randevu bağlantısı aynı kalır.
     - Kategorisi olmayan işletmeler bugünkü düz listeyi görmeye devam eder.
     - Eski uygulama `services.select('*')` ile okur; yeni sütun yok sayılır. Eski uygulama hizmet eklediğinde sütun NULL kalır.
  3. RPC'ler (sahip, yönetici veya işletmeyi düzenleyebilen saha temsilcisi)
     - save_service_category(p_business, p_id, p_name) → uuid      (oluştur / yeniden adlandır)
     - delete_service_category(p_id)                                (hizmetler kategorisiz kalır)
     - reorder_service_categories(p_business, p_ids uuid[])        (sıralama)
     - assign_services_category(p_business, p_services uuid[], p_category uuid) → integer
       Tek işlemde toplu taşıma; p_category NULL ise "kategorisiz" yapar. En fazla 1000 hizmet.
  4. Tetikleyici: bir hizmet yalnızca kendi işletmesinin kategorisine bağlanabilir.

  Geri alma:
    DROP FUNCTION public.save_service_category(uuid,uuid,text), public.delete_service_category(uuid),
      public.reorder_service_categories(uuid,uuid[]), public.assign_services_category(uuid,uuid[],uuid);
    DROP FUNCTION private.save_service_category(uuid,uuid,text), private.delete_service_category(uuid),
      private.reorder_service_categories(uuid,uuid[]), private.assign_services_category(uuid,uuid[],uuid),
      private.can_edit_catalog(uuid);
    DROP TRIGGER services_category_same_business ON public.services;
    ALTER TABLE public.services DROP COLUMN category_id;
    DROP TABLE public.service_categories;
*/

CREATE TABLE IF NOT EXISTS public.service_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 60),
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS service_categories_business_name_key
  ON public.service_categories (business_id, lower(btrim(name)));
CREATE INDEX IF NOT EXISTS service_categories_business_idx
  ON public.service_categories (business_id, sort_order);

ALTER TABLE public.service_categories ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.service_categories FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.service_categories TO anon, authenticated;
GRANT ALL ON public.service_categories TO service_role;

-- Same visibility as services: approved businesses for everyone; owners, admins and agents always.
DROP POLICY IF EXISTS service_categories_select ON public.service_categories;
CREATE POLICY service_categories_select ON public.service_categories FOR SELECT TO anon, authenticated USING (
  EXISTS (SELECT 1 FROM public.businesses b WHERE b.id = service_categories.business_id AND b.status = 'approved')
  OR ((SELECT auth.role()) = 'authenticated'
      AND ((SELECT auth.jwt()) ->> 'is_anonymous')::boolean IS NOT TRUE
      AND (private.owns_business(business_id) OR (SELECT private.is_admin())
           OR business_id IN (SELECT private.field_agent_business_ids(false))))
);

ALTER TABLE public.services
  ADD COLUMN IF NOT EXISTS category_id uuid REFERENCES public.service_categories(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS services_category_idx ON public.services (category_id) WHERE category_id IS NOT NULL;

CREATE OR REPLACE FUNCTION private.services_category_same_business()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = private, public AS $$
BEGIN
  IF NEW.category_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM service_categories c WHERE c.id = NEW.category_id AND c.business_id = NEW.business_id) THEN
    -- Moving a service to another business (admin) drops a category that does not belong there.
    IF TG_OP = 'UPDATE' AND NEW.business_id IS DISTINCT FROM OLD.business_id
       AND NEW.category_id IS NOT DISTINCT FROM OLD.category_id THEN
      NEW.category_id := NULL;
    ELSE
      RAISE EXCEPTION 'VEYRA_INVALID_INPUT';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION private.services_category_same_business() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS services_category_same_business ON public.services;
CREATE TRIGGER services_category_same_business
  BEFORE INSERT OR UPDATE OF category_id, business_id ON public.services
  FOR EACH ROW EXECUTE FUNCTION private.services_category_same_business();

-- Who may edit a business's catalogue: the same people the services RLS lets write.
CREATE OR REPLACE FUNCTION private.can_edit_catalog(p_business uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = private, public AS $$
  SELECT coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false
     AND private.is_active_member()
     AND (private.owns_business(p_business)
          OR private.is_admin()
          OR p_business IN (SELECT private.field_agent_business_ids(true)));
$$;
REVOKE EXECUTE ON FUNCTION private.can_edit_catalog(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.can_edit_catalog(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION private.save_service_category(p_business uuid, p_id uuid, p_name text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = private, public AS $$
DECLARE
  v_name text := regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g');
  v_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'VEYRA_AUTH_REQUIRED'; END IF;
  PERFORM private.assert_active_member();
  IF p_business IS NULL OR NOT private.can_edit_catalog(p_business) THEN RAISE EXCEPTION 'VEYRA_FORBIDDEN'; END IF;
  IF char_length(v_name) NOT BETWEEN 1 AND 60 THEN RAISE EXCEPTION 'VEYRA_INVALID_INPUT'; END IF;
  IF EXISTS (SELECT 1 FROM service_categories WHERE business_id = p_business
             AND lower(name) = lower(v_name) AND id IS DISTINCT FROM p_id) THEN
    RAISE EXCEPTION 'VEYRA_INVALID_INPUT_DUPLICATE';
  END IF;

  IF p_id IS NULL THEN
    IF (SELECT count(*) FROM service_categories WHERE business_id = p_business) >= 100 THEN
      RAISE EXCEPTION 'VEYRA_LIMIT';
    END IF;
    INSERT INTO service_categories (business_id, name, sort_order)
    VALUES (p_business, v_name,
            coalesce((SELECT max(sort_order) + 1 FROM service_categories WHERE business_id = p_business), 0))
    RETURNING id INTO v_id;
  ELSE
    UPDATE service_categories SET name = v_name WHERE id = p_id AND business_id = p_business RETURNING id INTO v_id;
    IF v_id IS NULL THEN RAISE EXCEPTION 'VEYRA_NOT_FOUND'; END IF;
  END IF;
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION private.delete_service_category(p_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = private, public AS $$
DECLARE
  v_business uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'VEYRA_AUTH_REQUIRED'; END IF;
  PERFORM private.assert_active_member();
  SELECT business_id INTO v_business FROM service_categories WHERE id = p_id;
  IF v_business IS NULL THEN RAISE EXCEPTION 'VEYRA_NOT_FOUND'; END IF;
  IF NOT private.can_edit_catalog(v_business) THEN RAISE EXCEPTION 'VEYRA_FORBIDDEN'; END IF;
  -- Services stay where they are (category_id → NULL through the foreign key).
  DELETE FROM service_categories WHERE id = p_id;
END;
$$;

CREATE OR REPLACE FUNCTION private.reorder_service_categories(p_business uuid, p_ids uuid[])
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = private, public AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'VEYRA_AUTH_REQUIRED'; END IF;
  PERFORM private.assert_active_member();
  IF p_business IS NULL OR NOT private.can_edit_catalog(p_business) THEN RAISE EXCEPTION 'VEYRA_FORBIDDEN'; END IF;
  IF p_ids IS NULL OR cardinality(p_ids) > 100 THEN RAISE EXCEPTION 'VEYRA_INVALID_INPUT'; END IF;
  UPDATE service_categories c SET sort_order = o.ord - 1
  FROM unnest(p_ids) WITH ORDINALITY AS o(id, ord)
  WHERE c.id = o.id AND c.business_id = p_business;
END;
$$;

CREATE OR REPLACE FUNCTION private.assign_services_category(p_business uuid, p_services uuid[], p_category uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = private, public AS $$
DECLARE
  v_count integer;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'VEYRA_AUTH_REQUIRED'; END IF;
  PERFORM private.assert_active_member();
  IF p_business IS NULL OR NOT private.can_edit_catalog(p_business) THEN RAISE EXCEPTION 'VEYRA_FORBIDDEN'; END IF;
  IF p_services IS NULL OR cardinality(p_services) = 0 OR cardinality(p_services) > 1000 THEN
    RAISE EXCEPTION 'VEYRA_INVALID_INPUT';
  END IF;
  IF p_category IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM service_categories WHERE id = p_category AND business_id = p_business) THEN
    RAISE EXCEPTION 'VEYRA_NOT_FOUND';
  END IF;
  -- Every id must be a service of this business: all or nothing.
  IF (SELECT count(*) FROM services WHERE id = ANY (p_services) AND business_id = p_business)
     <> (SELECT count(DISTINCT x) FROM unnest(p_services) x) THEN
    RAISE EXCEPTION 'VEYRA_NOT_FOUND';
  END IF;
  UPDATE services SET category_id = p_category
  WHERE id = ANY (p_services) AND business_id = p_business AND category_id IS DISTINCT FROM p_category;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

CREATE OR REPLACE FUNCTION public.save_service_category(p_business uuid, p_id uuid, p_name text) RETURNS uuid
LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$ SELECT private.save_service_category(p_business, p_id, p_name); $$;
CREATE OR REPLACE FUNCTION public.delete_service_category(p_id uuid) RETURNS void
LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$ SELECT private.delete_service_category(p_id); $$;
CREATE OR REPLACE FUNCTION public.reorder_service_categories(p_business uuid, p_ids uuid[]) RETURNS void
LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$ SELECT private.reorder_service_categories(p_business, p_ids); $$;
CREATE OR REPLACE FUNCTION public.assign_services_category(p_business uuid, p_services uuid[], p_category uuid) RETURNS integer
LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$ SELECT private.assign_services_category(p_business, p_services, p_category); $$;

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'save_service_category(uuid,uuid,text)', 'delete_service_category(uuid)',
    'reorder_service_categories(uuid,uuid[])', 'assign_services_category(uuid,uuid[],uuid)'] LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION private.%s FROM PUBLIC, anon', f);
    EXECUTE format('REVOKE EXECUTE ON FUNCTION public.%s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION private.%s TO authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO authenticated, service_role', f);
  END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';
