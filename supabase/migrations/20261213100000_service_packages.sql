/*
  # Paket hizmetler: "Saç + Sakal ayrı ayrı ₺900, paket ₺700"

  İşletmeler "Saç ve Sakal Tıraşı" gibi paketleri sıradan bir hizmet olarak ekliyordu; paketin hangi
  hizmetleri içerdiği hiçbir yerde yazmıyordu. Bu yüzden müşteri saç ve sakalı ayrı ayrı sepete
  eklediğinde daha uygun paket önerilemiyordu. Hizmet adlarından tahmin güvenilir değil (canlı veride
  "Saç ve Sakal Tıraşı" ile "Saç Kesimi"/"Sakal Kesimi" adları bile eşleşmiyor), o yüzden paketin içeriğini
  işletme kendisi seçer.

  1. services.package_items uuid[]: boş = normal hizmet; 2–6 hizmet = bu hizmet, aynı işletmenin bu
     (paket olmayan) hizmetlerini içeren bir pakettir. Varsayılan '{}', yani eski uygulama sürümlerinin
     eklediği hizmetler normal hizmet olur. Okuma/yazma mevcut services yetkileriyle (sahip, saha ekibi,
     yönetici) yapılır; RPC değişmez.
  2. Kurallar (CHECK + BEFORE tetikleyici, hata kodu VEYRA_INVALID_INPUT_PACKAGE): kendini içeremez,
     aynı hizmet iki kez yazılamaz, yalnızca aynı işletmenin paket olmayan hizmetleri seçilebilir, bir
     paketin içindeki hizmet paket yapılamaz (paketler tek seviyelidir). Hizmet başka işletmeye taşınırsa
     paket içeriği temizlenir.
  3. Paketteki bir hizmet silinir ya da pasifleşirse paket içeriği değişmez; site o paketi müşteriye
     önermez ve işletme panelinde uyarı gösterir. (Başka satırları güncelleyen bir temizlik tetikleyicisi,
     yönetici/saha ekibi düzenleme kayıtlarına işletmenin dokunmadığı değişiklikler yazardı.)

  Öneri tamamen sitede hesaplanır (src/lib/cart.ts packageOffer): sepetteki hizmetlerin kampanyalı
  fiyat toplamı paketten pahalıysa ve aynı uzman paketi yapabiliyorsa "Paketle değiştir" çıkar.
  Randevu oluşturma değişmez: sunucu yalnızca seçilen hizmetleri kendi fiyatlarıyla fiyatlar.

  Tekrar çalıştırılabilir.

  Geri alma:
    DROP TRIGGER IF EXISTS services_package_items_check ON public.services;
    DROP FUNCTION IF EXISTS private.services_package_items_check();
    ALTER TABLE public.services DROP COLUMN IF EXISTS package_items;
    NOTIFY pgrst, 'reload schema';
*/

ALTER TABLE public.services ADD COLUMN IF NOT EXISTS package_items uuid[] NOT NULL DEFAULT '{}';

COMMENT ON COLUMN public.services.package_items IS
  'Paket hizmetin içerdiği hizmetler (aynı işletmenin paket olmayan 2–6 hizmeti). Boş: normal hizmet.';

ALTER TABLE public.services DROP CONSTRAINT IF EXISTS services_package_items_check;
ALTER TABLE public.services ADD CONSTRAINT services_package_items_check CHECK (
  cardinality(package_items) = 0
  OR (cardinality(package_items) BETWEEN 2 AND 6
      AND array_ndims(package_items) = 1
      AND array_position(package_items, NULL) IS NULL
      AND NOT (id = ANY (package_items)))
);

CREATE OR REPLACE FUNCTION private.services_package_items_check()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
  -- Yönetici hizmeti başka işletmeye taşıdı: eski işletmenin hizmetlerinden oluşan paket içeriği gider.
  IF TG_OP = 'UPDATE' AND NEW.business_id IS DISTINCT FROM OLD.business_id AND NEW.package_items = OLD.package_items THEN
    NEW.package_items := '{}';
  END IF;
  IF cardinality(NEW.package_items) = 0 THEN
    RETURN NEW;
  END IF;
  -- Değişmeyen içerik yeniden doğrulanmaz: içindeki bir hizmet sonradan silinse bile paketin adı,
  -- fiyatı vb. kaydedilebilsin (site bu paketi önermez).
  IF TG_OP = 'UPDATE' AND NEW.package_items = OLD.package_items AND NEW.business_id = OLD.business_id THEN
    RETURN NEW;
  END IF;
  IF (SELECT count(DISTINCT x) FROM unnest(NEW.package_items) x) <> cardinality(NEW.package_items)
     OR (SELECT count(*) FROM public.services s
         WHERE s.id = ANY (NEW.package_items) AND s.business_id = NEW.business_id AND cardinality(s.package_items) = 0)
        <> cardinality(NEW.package_items)
     OR EXISTS (SELECT 1 FROM public.services p
                WHERE p.business_id = NEW.business_id AND p.id <> NEW.id AND p.package_items @> ARRAY[NEW.id]) THEN
    RAISE EXCEPTION 'VEYRA_INVALID_INPUT_PACKAGE';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.services_package_items_check() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS services_package_items_check ON public.services;
CREATE TRIGGER services_package_items_check
  BEFORE INSERT OR UPDATE OF package_items, business_id ON public.services
  FOR EACH ROW EXECUTE FUNCTION private.services_package_items_check();

NOTIFY pgrst, 'reload schema';
