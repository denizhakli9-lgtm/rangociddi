import { useState, type ReactNode } from 'react';
import { CalendarCheck, MapPin, Search } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Badge } from '@/components/ui/Badge';
import { Logo, Segmented, Stars } from '@/components/ui/Brand';
import { Button } from '@/components/ui/Button';
import { ThemeToggle } from '@/components/ui/ThemeToggle';
import { SectorCard } from '@/components/sector/SectorCard';
import { SectorFilter } from '@/components/sector/SectorFilter';
import { SectorDot, SectorTag } from '@/components/sector/SectorTag';
import { PLANNED_CATEGORIES, SECTORS, categoriesOfSector, type SectorId } from '@/lib/sectors';
import { useSkin, type Skin } from '@/lib/theme';
import { useSeo } from '@/lib/seo/useSeo';

/**
 * /tema-onizleme: yeni görünümün (data-skin='v2') renklerini, yazısını ve sektör bileşenlerini tek
 * sayfada gösterir. Hiçbir yerden bağlantı verilmez ve arama motorlarına kapalıdır; buradaki
 * görünüm seçimi yalnızca bu cihazda geçerlidir (TEMA-REHBERI.md). Yalnızca Türkçedir.
 */

const SWATCHES: { name: string; className: string; note: string }[] = [
  { name: 'ink', className: 'bg-ink', note: 'Sayfa zemini' },
  { name: 'soft', className: 'bg-soft', note: 'Bölüm zemini' },
  { name: 'coal', className: 'bg-coal', note: 'Kart' },
  { name: 'coal-2', className: 'bg-coal-2', note: 'İç yüzey' },
  { name: 'coal-3', className: 'bg-coal-3', note: 'Basılı yüzey' },
  { name: 'line', className: 'bg-line', note: 'Çizgi' },
  { name: 'line-strong', className: 'bg-line-strong', note: 'Belirgin çizgi' },
  { name: 'mist-2', className: 'bg-mist-2', note: 'Soluk metin' },
  { name: 'mist', className: 'bg-mist', note: 'İkincil metin' },
  { name: 'white', className: 'bg-white', note: 'Metin' },
  { name: 'primary', className: 'bg-primary', note: 'Ana eylem' },
  { name: 'gold-500', className: 'bg-gold-500', note: 'Vurgu' },
];

// Yalnızca Güzellik için depoda kullanım hakkı kayıtlı fotoğraf var (GORSEL-KAYNAKLARI.md).
const PHOTOS: Partial<Record<SectorId, string>> = { guzellik: '/sector-hair-5.webp' };

function Section({ title, text, children }: { title: string; text?: string; children: ReactNode }) {
  return (
    <section className="border-t border-line py-10">
      <h2 className="font-display text-2xl text-white">{title}</h2>
      {text && <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-mist">{text}</p>}
      <div className="mt-6">{children}</div>
    </section>
  );
}

export default function ThemePreview() {
  useSeo({ title: 'Tema önizleme | Rango', description: 'Rango arayüz görünümü önizlemesi.', path: '/tema-onizleme', noindex: true });
  const [skin, setSkin] = useSkin();
  const [sector, setSector] = useState<SectorId | null>(null);
  const shown = sector ? SECTORS.filter((s) => s.id === sector) : SECTORS;

  return (
    <div className="min-h-screen bg-ink pb-16 pt-[env(safe-area-inset-top)]">
      <header className="sticky top-0 z-10 border-b border-line bg-ink/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <Link to="/" aria-label="Rango ana sayfa">
            <Logo size="sm" />
          </Link>
          <div className="flex items-center gap-2">
            <Segmented<Skin> value={skin} onChange={setSkin} options={[{ value: 'classic', label: 'Klasik' }, { value: 'v2', label: 'Yeni' }]} />
            <ThemeToggle />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 sm:px-6">
        <div className="py-10 sm:py-14">
          <p className="eyebrow">Tema önizleme</p>
          <h1 className="mt-3 max-w-3xl font-display text-4xl leading-[1.05] text-white sm:text-6xl">Randevunun yeni yolu.</h1>
          <p className="mt-4 max-w-xl text-[15px] leading-relaxed text-mist">
            Sağ üstten “Klasik” ve “Yeni” görünüm arasında geçin; güneş/ay düğmesi açık ve koyu temayı değiştirir. Seçiminiz yalnızca bu cihazda
            geçerlidir; sitenin diğer sayfalarını da aynı görünümle gezebilirsiniz.
          </p>
          <div className="mt-7 flex max-w-2xl items-center gap-2 rounded-2xl border border-line bg-coal p-2 shadow-float">
            <Search aria-hidden="true" className="ml-3 h-[18px] w-[18px] shrink-0 text-mist-2" />
            <input aria-label="Hizmet veya işletme" placeholder="Hizmet veya işletme arayın" className="min-w-0 flex-1 bg-transparent py-2 text-sm text-white placeholder:text-mist-3 focus:outline-none" />
            <span className="hidden items-center gap-1.5 border-l border-line pl-3 pr-2 text-sm text-mist sm:flex">
              <MapPin aria-hidden="true" className="h-4 w-4" /> İzmir
            </span>
            <Button>Ara</Button>
          </div>
        </div>

        <Section title="Sektörler" text="Her sektör kendi rengini taşır: koyu ton yazıda ve noktada, açık ton kart zemininde. Fotoğrafı olmayan sektörler şimdilik simgeyle görünür.">
          <SectorFilter value={sector} onChange={setSector} />
          <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            {shown.map((s) => (
              <SectorCard key={s.id} sector={s} image={PHOTOS[s.id]} to="/kategoriler" />
            ))}
          </div>
          <div className="mt-6 flex flex-wrap gap-2">
            {SECTORS.map((s) => (
              <SectorTag key={s.id} sector={s.id} className="border border-line">
                {s.name.tr}
              </SectorTag>
            ))}
          </div>
          <div className="mt-6 grid gap-x-8 gap-y-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
            {SECTORS.filter((s) => s.status === 'soon').map((s) => (
              <div key={s.id}>
                <p className="flex items-center gap-2 font-semibold text-white">
                  <SectorDot sector={s.id} /> {s.name.tr}
                </p>
                <p className="mt-1 text-mist">{categoriesOfSector(PLANNED_CATEGORIES, s.id).map((c) => c.tr).join(' · ')}</p>
              </div>
            ))}
          </div>
        </Section>

        <Section title="Renkler" text="Bileşenler bu adları kullanır; görünüm ve tema değişince değerler kendiliğinden döner.">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
            {SWATCHES.map((s) => (
              <div key={s.name}>
                <div className={`h-16 rounded-xl border border-line ${s.className}`} />
                <p className="mt-2 text-[13px] font-semibold text-white">{s.name}</p>
                <p className="text-xs text-mist-2">{s.note}</p>
              </div>
            ))}
          </div>
          <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-5">
            {SECTORS.map((s) => (
              <div key={s.id} data-sector={s.id} className="rounded-xl bg-sector-tint p-3">
                <div className="h-9 rounded-lg bg-sector" />
                <p className="mt-2 text-[13px] font-semibold text-sector">{s.short.tr}</p>
                <p className="text-xs text-sector-sub">data-sector=&quot;{s.id}&quot;</p>
              </div>
            ))}
          </div>
        </Section>

        <Section title="Yazı">
          <div className="grid gap-8 lg:grid-cols-2">
            <div>
              <p className="eyebrow">Başlık (font-display)</p>
              <p className="mt-2 font-display text-5xl leading-none text-white">Size en yakın saat</p>
              <p className="mt-3 font-display text-3xl text-white">İzmir’de bugün müsait olanlar</p>
              <p className="mt-3 font-display text-xl text-white">Karşıyaka · Bornova · Alsancak</p>
            </div>
            <div>
              <p className="eyebrow">Metin (font-sans)</p>
              <p className="mt-2 text-lg font-semibold text-white">Atölye Berber</p>
              <p className="mt-1 text-sm leading-relaxed text-mist">Hizmetleri ve fiyatları karşılaştırın, size uyan saati seçin. Kapora isteyen işletmelerde tutar ödeme adımından önce gösterilir.</p>
              <p className="mt-2 flex items-center gap-2 text-sm text-white">
                <Stars value={5} /> <span className="font-semibold">4,9</span> <span className="text-mist-2">(128)</span>
                <span className="text-gold-400">Tümünü gör</span>
              </p>
            </div>
          </div>
        </Section>

        <Section title="Denetimler">
          <div className="flex flex-wrap items-center gap-3">
            <Button>Randevu al</Button>
            <Button variant="outline">Hizmetleri gör</Button>
            <Button variant="dark">Düzenle</Button>
            <Button variant="ghost">Vazgeç</Button>
            <Button variant="danger">İptal et</Button>
            <Button size="sm">Küçük</Button>
            <Button size="lg" icon={<CalendarCheck className="h-[18px] w-[18px]" />}>Büyük</Button>
          </div>
          <div className="mt-5 flex flex-wrap items-center gap-2">
            <Badge tone="gold">Öne çıkan</Badge>
            <Badge tone="success">Onaylandı</Badge>
            <Badge tone="warning">Ödeme bekliyor</Badge>
            <Badge tone="info">Onay bekliyor</Badge>
            <Badge tone="error">Reddedildi</Badge>
            <Badge>İptal</Badge>
            <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-gold-500 px-1.5 text-[10px] font-bold text-ink">3</span>
          </div>
          <div className="mt-5 grid gap-4 md:grid-cols-3">
            <div className="card p-5">
              <p className="text-sm font-semibold text-white">Kart</p>
              <p className="mt-1 text-sm text-mist">Sayfa zemininde duran düz yüzey.</p>
              <input className="input mt-4" placeholder="Ad Soyad" aria-label="Ad Soyad" />
            </div>
            <div className="card-gold p-5">
              <p className="text-sm font-semibold text-white">Vurgulu kart</p>
              <p className="mt-1 text-sm text-mist">Seçili ya da öne çıkan içerik.</p>
              <label className="mt-4 flex items-center gap-2 text-sm text-white">
                <input type="checkbox" defaultChecked className="h-4 w-4 accent-[#D4AF37]" /> Koşulları okudum
              </label>
            </div>
            <div className="rounded-2xl bg-soft p-5">
              <p className="text-sm font-semibold text-white">Bölüm zemini</p>
              <p className="mt-1 text-sm text-mist">Alt bilgi ve sakin şeritler.</p>
              <div className="skeleton mt-4 h-10" />
            </div>
          </div>
        </Section>

        <Section title="Ters panel">
          <div className="rounded-3xl bg-band p-7 sm:p-10">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-band-sub">İşletmeler için</p>
            <p className="mt-3 max-w-xl font-display text-3xl text-band-fg sm:text-4xl">İşletme sahibi misiniz?</p>
            <p className="mt-3 max-w-lg text-sm leading-relaxed text-band-sub">İşletmenizi Rango’ya ekleyin: hizmetlerinizi, fiyatlarınızı ve çalışma saatlerinizi tanımlayın, müşterileriniz sizden online randevu alsın.</p>
            <div className="mt-6 flex flex-wrap gap-3 border-t border-band-line pt-6">
              <span className="inline-flex min-h-11 items-center rounded-xl bg-band-fg px-5 text-sm font-semibold text-band">İşletme hesabı oluştur</span>
              <span className="inline-flex min-h-11 items-center rounded-xl border border-band-line px-5 text-sm font-semibold text-band-fg">WhatsApp’tan sorun</span>
            </div>
          </div>
        </Section>
      </main>
    </div>
  );
}
