# Rango – Tema Rehberi

Rango'nun tek görünümü vardır: nötr zemin, beş sektörün kendi rengi ve tek yazı ailesi (Figtree). Aydınlık ve
karanlık tema aynı görünümün iki halidir; ziyaretçi aydınlık temayla başlar, karanlığı kendisi seçer.

Bu rehber renklerin ve bileşenlerin nerede durduğunu, sektörlerin nasıl açıldığını ve geçişten sonra kalan işleri anlatır.

---

## 1. Nasıl çalışır

- `index.html` içindeki `<html data-skin="v2" data-theme="light">` görünümü ve temayı taşır. `public/theme.js`
  sayfa çizilmeden önce ziyaretçinin tema seçimini (`rango-theme`) uygular.
- Renkler `src/index.css` içinde değişkendir (`data-skin='v2'` blokları). Bileşenler renkleri adlarıyla kullanır;
  bir değer değiştiğinde bütün site birlikte değişir.
- `src/index.css` dosyasının başındaki `:root` değerleri eski (altın-krem) görünümden kalmıştır ve artık hiçbir
  sayfada kullanılmaz.

| Sınıf | Anlamı | Aydınlık / karanlık |
|---|---|---|
| `bg-ink` | Sayfa zemini | beyaz / `#0E1013` |
| `bg-coal`, `bg-coal-2`, `bg-coal-3` | Kart ve iç yüzeyler | |
| `bg-soft` | Sakin bölüm zemini (alt bilgi, liste bandı) | `#F5F5F2` / `#14161A` |
| `text-white`, `text-mist`, `text-mist-2` | Metin, ikincil metin, soluk metin | |
| `border-line`, `border-line-strong` | Çizgi, belirgin çizgi | |
| `bg-primary` + `text-primary-fg` | Ana eylem | siyah üstüne beyaz / tersi |
| `bg-band`, `text-band-fg`, `text-band-sub`, `border-band-line` | Koyu panel (işletme çağrısı, yaklaşan randevu) | |
| `font-display` | Başlıklar | Figtree, kalın |
| `rounded-xl` / `2xl` / `3xl` | Köşeler | 12 / 18 / 28 px |
| `shadow-float`, `shadow-tile` | Yüzen kutu (arama), kart | |
| `.tile` | Kart yüzeyi | |
| `.bleed` | İçeriği ortada tutup zemini ekranın iki kenarına taşıyan bant | |

Adlar tarihseldir: `text-white` "metin rengi", `bg-ink` "sayfa zemini" demektir ve temaya göre değişir.

## 2. Sektörler

Beş sektör `src/lib/sectors.ts` dosyasındadır: `guzellik`, `saglik`, `spor`, `egitim`, `evcil`.
Bir öğeye `data-sector="saglik"` verildiğinde içindeki şu sınıflar o sektörün rengini alır (iki temada ayrı):

- `text-sector`, `bg-sector`: sektörün koyu tonu (yazı, nokta)
- `bg-sector-tint`: açık zemini (kart, sayfa bandı)
- `text-sector-sub`: o zemindeki ikincil metin

**Bir sektör ne zaman "açık" görünür?** Elle açılmaz: sektörde randevu alınabilen (gerçek ve en az bir hizmeti
olan) ilk işletme yayına girdiğinde kartı kendiliğinden "Keşfet"e döner ve `/izmir/<sektör>` sayfası açılır.
O zamana kadar kart "Yakında" der. Veritabanında sektör sütunu yoktur; bir kategorinin sektörünü
`categorySector(kategori)` slug'dan bulur, listede olmayan her kategori Güzellik ve Bakım sayılır.

**Yeni sektöre kategori eklemek:** `categories` tablosuna satır (taslak liste: `PLANNED_CATEGORIES`; başka bir
slug kullanılırsa `LIVE_CATEGORIES`'e yazılır), İngilizce adı `src/i18n/categories.ts`. Kendi fotoğrafı olmayan
işletme sektörünün fotoğrafını kapak olarak alır (`sektor-<ad>.webp`; kaynaklar `GORSEL-KAYNAKLARI.md`).

## 3. Sayfalar iki kez çizilir

Arama motorlarına açık sayfalar hem uygulamada (React) hem de derleme sırasında statik HTML olarak üretilir.
İkisinin aynı görünmesi için sınıflar tek yerde durur:

- İçerik blokları: `src/lib/seo/blockStyles.ts` → `src/components/seo/Blocks.tsx` ve `seo/renderBlocks.ts`
- Ana sayfa ve kategoriler: `src/lib/seo/homeStyles.ts` → `src/pages/customer/Home.tsx`, `Categories.tsx` ve `seo/prerender.ts`
- Üst menü ve alt bilgi: `src/components/layout/CustomerLayout.tsx`, `src/components/legal/LegalFooter.tsx` ve `seo/prerender.ts` içindeki `shell()`
- Süs öğeleri (fotoğraf kolajı, örnek takvim): `src/lib/seo/homeArt.ts`

Birini değiştiren öbürünü de değiştirir; `npm run build` statik sayfaları `dist/_seo` altına yazar.

## 4. Geçişten sonra kalan işler

- **Mobil uygulamalar:** yeni görünüm uygulamalara yeni sürüm derlenip mağazalara gönderildiğinde gelir.
  Simge her iki uygulamada da Google Play'deki gibi: beyaz R ve altında sektör renklerinde beş nokta (`assets/icon.png`,
  `MOBIL-REHBERI.md` 4). Açılış ekranı yeni logoyla. App Store'daki simge derlemeden gelir: eski siyah-altın simge, yeni
  simgeli bir derleme onaylanınca değişir.
  Mağaza görselleri yeni temayla hazır (`magaza/ios/`, `magaza/android/`; `APP-STORE-REHBERI.md`, `MOBIL-REHBERI.md` 3e).
- **Bakım sayfası:** `src/pages/Maintenance.tsx` kendi (siyah-altın) tasarımını taşır.
- **Metinler:** site başlığı ve açıklamaları "kuaför, berber ve güzellik" der (`index.html`, `src/lib/seo`);
  yeni sektörler açıldıkça güncellenmelidir. "İşletmeler için" sayfası da güzellik işletmelerine seslenir.
- **Hazır kapaklar:** işletme panelindeki kapak seçici yalnızca güzellik fotoğrafları sunar.
- **Uygulama indirme bölümü:** App Store bağlantısı geldiğinde ana sayfaya eklenecek.
- **Eski değerler:** `src/index.css` içindeki eski görünüm değişkenleri temizlenebilir.

## 5. Test

```bash
npm run typecheck
npm run lint
npm run build
bash tests/e2e/run_all.sh
```

`tests/e2e/s5_skin.cjs` görünümü ve temayı dener: her ziyaret yeni görünümle ve aydınlık başlar, karanlık mod
seçimi hatırlanır, sektör renkleri temaya uyar.
