-- Eğitim ve Dersler sektörü açılıyor (10 Aralık 2026).
--
-- 1) Kategorinin sektörü artık veritabanında tutulur (`categories.sector`). Böylece yönetim
--    panelinden eklenen yeni bir kategori (ör. "Almanca") kod değişmeden doğru sektörün altında
--    görünür. Sütunu olmayan eski uygulama sürümleri sektörü eskisi gibi slug'dan bulur.
-- 2) Özel ders veren eğitmenlerin seçebileceği ders kategorileri eklenir.
--
-- Yalnızca ekleme yapar: var olan kategorilerin adı, sırası ve işletmeleri değişmez.

ALTER TABLE public.categories ADD COLUMN IF NOT EXISTS sector text NOT NULL DEFAULT 'guzellik';

ALTER TABLE public.categories DROP CONSTRAINT IF EXISTS categories_sector_check;
ALTER TABLE public.categories
  ADD CONSTRAINT categories_sector_check CHECK (sector IN ('guzellik', 'saglik', 'spor', 'egitim', 'evcil'));

COMMENT ON COLUMN public.categories.sector IS
  'Kategorinin sektörü: guzellik, saglik, spor, egitim, evcil (src/lib/sectors.ts ile aynı kimlikler).';

-- Yönetim panelinden eklenmiş "Pet Kuaför" kategorisi Evcil Hayvan sektöründedir.
UPDATE public.categories SET sector = 'evcil' WHERE slug = 'gromming';

INSERT INTO public.categories (slug, name, description, icon, sort_order, is_active, sector) VALUES
  ('ozel-ders',        'Özel Ders',           'Okul derslerine destek, ödev takibi ve birebir özel ders', 'graduation', 20, true, 'egitim'),
  ('matematik',        'Matematik',           'İlkokuldan üniversiteye matematik ve geometri dersleri',    'calculator', 21, true, 'egitim'),
  ('fen-bilimleri',    'Fen Bilimleri',       'Fizik, kimya, biyoloji ve fen bilimleri dersleri',          'flask',      22, true, 'egitim'),
  ('turkce-edebiyat',  'Türkçe ve Edebiyat',  'Türkçe, edebiyat, paragraf ve kompozisyon çalışmaları',     'book',       23, true, 'egitim'),
  ('sosyal-bilimler',  'Sosyal Bilimler',     'Tarih, coğrafya, felsefe ve sosyal bilgiler dersleri',      'globe',      24, true, 'egitim'),
  ('ingilizce',        'İngilizce',           'Okul desteği, konuşma pratiği ve sınav İngilizcesi',        'languages',  25, true, 'egitim'),
  ('yabanci-dil',      'Yabancı Dil',         'Almanca, Fransızca, İspanyolca ve diğer diller',            'messages',   26, true, 'egitim'),
  ('sinav-hazirlik',   'Sınav Hazırlık',      'LGS, YKS, KPSS ve dil sınavlarına hazırlık',                'target',     27, true, 'egitim'),
  ('ilkokul-dersleri', 'İlkokul Dersleri',    'Okuma yazma, ödev desteği ve ilkokul dersleri',             'pencil',     28, true, 'egitim'),
  ('muzik-dersi',      'Müzik Dersi',         'Piyano, gitar, keman, şan ve diğer enstrümanlar',           'music',      29, true, 'egitim'),
  ('yazilim-kodlama',  'Yazılım ve Kodlama',  'Programlama, robotik kodlama ve bilgisayar dersleri',       'code',       30, true, 'egitim'),
  ('resim-sanat',      'Resim ve Sanat',      'Resim, çizim, seramik ve el sanatları dersleri',            'palette',    31, true, 'egitim')
-- Aynı slug önceden elle eklenmişse adı ve açıklaması korunur; yalnızca sektörü düzeltilir ve açılır.
ON CONFLICT (slug) DO UPDATE SET sector = EXCLUDED.sector, is_active = true;
