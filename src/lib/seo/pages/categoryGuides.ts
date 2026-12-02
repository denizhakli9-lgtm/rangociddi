/**
 * Kategori sayfalarının (`/izmir/kuafor`, `/izmir/buca/berber` …) arama motorları için yazılmış
 * kısmı: insanların aynı hizmeti aradığı farklı sözcükler (eş anlamlılar) ve hizmeti anlatan kısa
 * bir rehber metni.
 *
 * Bu metinler hizmetin kendisini anlatır; Rango'daki işletmeler hakkında sayı, kalite, garanti
 * ya da fiyat iddiası İÇERMEZ (fiyatlar ve işletme sayısı sayfada gerçek veriden gelir). Yeni bir
 * kategori eklendiğinde buraya da bir kayıt eklenebilir; kaydı olmayan kategori sayfası rehber
 * metni olmadan, kategori adıyla yayınlanır.
 */
import type { SeoLang } from '../meta';

export interface CategoryGuide {
  /** Search phrase used in the title next to the category name, e.g. "Erkek Kuaförü". */
  titleAlias?: { tr: string; en: string };
  /** Words people search for the same thing; shown as "sık aranan hizmetler". */
  searchedFor: string[];
  /** Two short paragraphs; `{yer}` is replaced with the place name with its locative suffix ("Buca’da"). */
  intro: { tr: string[]; en: string[] };
}

const GUIDES: Record<string, CategoryGuide> = {
  kuafor: {
    titleAlias: { tr: 'Kadın Kuaförü', en: 'Hair Salons' },
    searchedFor: ['Saç kesimi', 'Fön', 'Saç boyama', 'Röfle', 'Balyaj', 'Ombre', 'Gelin saçı', 'Topuz', 'Keratin bakımı', 'Saç bakımı'],
    intro: {
      tr: [
        'Kuaförler saç kesimi, fön, boya, röfle, balyaj ve özel gün saçı gibi hizmetler sunar. Hizmetin süresi ve fiyatı saçın uzunluğuna, kullanılan ürüne ve uzmana göre değişir; bu yüzden fiyatı randevudan önce görmek işinizi kolaylaştırır.',
        '{yer} kuaför randevusunu Rango’dan online alabilirsiniz: işletmenin hizmet listesinden hizmetinizi seçin, uzmanınızı ve size uyan boş saati belirleyin. Telefonla aramanıza gerek kalmaz.',
      ],
      en: [
        'Hair salons offer haircuts, blow-dries, colouring, highlights, balayage and special-occasion styling. Duration and price depend on hair length, products and the stylist, so seeing the price before you book helps.',
        'Book a hair salon {in} online with Rango: pick your service from the salon’s list, choose a stylist and a free time. No phone call needed.',
      ],
    },
  },
  berber: {
    titleAlias: { tr: 'Erkek Kuaförü', en: 'Men’s Barbers' },
    searchedFor: ['Erkek saç kesimi', 'Sakal tıraşı', 'Sakal tasarımı', 'Saç ve sakal', 'Fade kesim', 'Sıcak havlu tıraşı', 'Çocuk saç kesimi', 'Erkek cilt bakımı'],
    intro: {
      tr: [
        'Berberler ve erkek kuaförleri saç kesimi, sakal tıraşı ve sakal tasarımı, saç ve sakal paketleri ile erkek cilt bakımı gibi hizmetler sunar. Kesim tarzı ve hizmet süresi işletmeye göre değişir.',
        '{yer} berber randevusunu Rango’dan online alabilirsiniz: hizmetinizi ve berberinizi seçin, boş saatlerden size uyanı belirleyin. Sıra beklemeden, belirlediğiniz saatte gidersiniz.',
      ],
      en: [
        'Barbers offer haircuts, beard shaves and trims, hair-and-beard packages and men’s skin care. Styles and durations differ between shops.',
        'Book a barber {in} online with Rango: choose your service and barber, then a free time that suits you, and skip the queue.',
      ],
    },
  },
  nailart: {
    titleAlias: { tr: 'Protez Tırnak', en: 'Nail Art' },
    searchedFor: ['Protez tırnak', 'Jel tırnak', 'Kalıcı oje', 'Tırnak süsleme', 'Nail art tasarım', 'Protez tırnak dolgu', 'Protez tırnak çıkarma', 'Manikür'],
    intro: {
      tr: [
        'Nail art; protez ve jel tırnak, kalıcı oje ve tırnak süsleme uygulamalarını kapsar. Protez tırnak ilk uygulamadan sonra belirli aralıklarla dolgu ister; tasarımın ayrıntısına göre süre ve fiyat değişir.',
        '{yer} nail art ve protez tırnak randevusunu Rango’dan online alabilirsiniz: uygulamayı seçin, size uyan boş saati belirleyin.',
      ],
      en: [
        'Nail art covers acrylic and gel nails, gel polish and nail decoration. Acrylic nails need refills at regular intervals; time and price depend on the design.',
        'Book nail art and acrylic nails {in} online with Rango: choose the treatment and a free time that suits you.',
      ],
    },
  },
  manikur: {
    titleAlias: { tr: 'Kalıcı Oje', en: 'Gel Polish' },
    searchedFor: ['Manikür', 'Kalıcı oje', 'Jel oje', 'Protez tırnak', 'Tırnak bakımı', 'Nail art', 'Kalıcı oje çıkarma'],
    intro: {
      tr: [
        'Manikür; tırnak ve el bakımı, kalıcı oje, jel uygulamalar ve tırnak süslemeyi kapsar. Kalıcı oje normal ojeye göre daha uzun süre dayanır ve çıkarılması için ayrı bir işlem gerekir.',
        '{yer} manikür ve kalıcı oje randevusunu Rango’dan online alabilirsiniz: hizmeti seçin, size uyan boş saati belirleyin.',
      ],
      en: [
        'Manicures cover nail and hand care, gel polish, gel treatments and nail decoration. Gel polish lasts longer than regular polish and needs a separate removal.',
        'Book a manicure or gel polish {in} online with Rango: choose the service and a free time that suits you.',
      ],
    },
  },
  pedikur: {
    titleAlias: { tr: 'Ayak Bakımı', en: 'Foot Care' },
    searchedFor: ['Pedikür', 'Ayak bakımı', 'Kalıcı oje (ayak)', 'Spa pedikür', 'Topuk bakımı'],
    intro: {
      tr: [
        'Pedikür; ayak ve tırnak bakımı, topuk bakımı ve ayak tırnaklarına kalıcı oje gibi uygulamaları kapsar.',
        '{yer} pedikür randevusunu Rango’dan online alabilirsiniz: hizmeti seçin, size uyan boş saati belirleyin.',
      ],
      en: ['Pedicures cover foot and nail care, heel care and gel polish for toenails.', 'Book a pedicure {in} online with Rango: choose the service and a free time.'],
    },
  },
  masaj: {
    titleAlias: { tr: 'Masaj Salonu', en: 'Massage' },
    searchedFor: ['Klasik masaj', 'Rahatlatıcı masaj', 'Aromaterapi masajı', 'Sıcak taş masajı', 'Bölgesel masaj', 'Çift masajı'],
    intro: {
      tr: [
        'Masaj salonlarında rahatlatıcı, aromaterapi, sıcak taş ve bölgesel masaj gibi uygulamalar sunulur. Seans süresi genellikle 30 ile 90 dakika arasındadır; fiyat süreye ve masaj türüne göre değişir.',
        '{yer} masaj randevusunu Rango’dan online alabilirsiniz: masaj türünü ve süresini seçin, size uyan boş saati belirleyin.',
      ],
      en: [
        'Massage salons offer relaxing, aromatherapy, hot-stone and targeted massages. Sessions usually last 30 to 90 minutes; price depends on duration and type.',
        'Book a massage {in} online with Rango: choose the type and length, then a free time.',
      ],
    },
  },
  spa: {
    titleAlias: { tr: 'Hamam', en: 'Hammam' },
    searchedFor: ['Spa', 'Hamam', 'Kese köpük', 'Masaj', 'Sauna', 'Spa paketi'],
    intro: {
      tr: ['Spa ve hamamlarda kese köpük, masaj ve sauna gibi uygulamalar tek başına ya da paket olarak sunulur.', '{yer} spa ve hamam randevusunu Rango’dan online alabilirsiniz.'],
      en: ['Spas and hammams offer scrubs, foam massage, massages and sauna, alone or as packages.', 'Book a spa or hammam {in} online with Rango.'],
    },
  },
  'guzellik-merkezi': {
    searchedFor: ['Kaş tasarımı', 'Kirpik lifting', 'İpek kirpik', 'Makyaj', 'Ağda', 'Cilt bakımı', 'Kalıcı oje', 'Protez tırnak'],
    intro: {
      tr: [
        'Güzellik merkezleri kaş ve kirpik uygulamaları, makyaj, ağda, cilt bakımı ve tırnak bakımı gibi birçok hizmeti bir arada sunar.',
        '{yer} güzellik merkezi randevusunu Rango’dan online alabilirsiniz: hizmeti seçin, size uyan boş saati belirleyin.',
      ],
      en: ['Beauty salons offer brow and lash treatments, make-up, waxing, skin care and nail care in one place.', 'Book a beauty salon {in} online with Rango.'],
    },
  },
  'cilt-bakimi': {
    searchedFor: ['Cilt bakımı', 'Klasik cilt bakımı', 'Hydrafacial', 'Leke bakımı', 'Akne bakımı', 'Peeling'],
    intro: {
      tr: ['Cilt bakımı; temizleme, peeling, maske ve cilt tipine göre yapılan bakım uygulamalarını kapsar.', '{yer} cilt bakımı randevusunu Rango’dan online alabilirsiniz.'],
      en: ['Facials cover cleansing, peeling, masks and treatments matched to your skin type.', 'Book a facial {in} online with Rango.'],
    },
  },
  'sac-bakimi': {
    searchedFor: ['Keratin bakımı', 'Saç botoksu', 'Brezilya fönü', 'Saç bakım kürü', 'Onarıcı bakım'],
    intro: {
      tr: ['Saç bakımı; keratin, saç botoksu ve onarıcı bakım gibi saçı besleyen ve düzleştiren uygulamaları kapsar.', '{yer} saç bakımı randevusunu Rango’dan online alabilirsiniz.'],
      en: ['Hair treatments include keratin, hair botox and repair treatments that nourish and smooth the hair.', 'Book a hair treatment {in} online with Rango.'],
    },
  },
  'lazer-epilasyon': {
    searchedFor: ['Lazer epilasyon', 'Tüm vücut lazer', 'Bölgesel lazer', 'Buz lazer'],
    intro: {
      tr: ['Lazer epilasyon genellikle birkaç seans olarak, seanslar arasında belirli aralıklarla uygulanır; seans sayısı kişiye ve bölgeye göre değişir.', '{yer} lazer epilasyon randevusunu Rango’dan online alabilirsiniz.'],
      en: ['Laser hair removal is usually done in several sessions at intervals; the number depends on the person and the area.', 'Book laser hair removal {in} online with Rango.'],
    },
  },
};

export function categoryGuide(slug: string | undefined): CategoryGuide | undefined {
  return slug ? GUIDES[slug] : undefined;
}

/** The guide's paragraphs for a place: `placeLocTr` is "Buca’da", `placeEn` is "Buca, İzmir". */
export function guideParagraphs(guide: CategoryGuide, lang: SeoLang, placeLocTr: string, placeEn: string): string[] {
  return lang === 'en' ? guide.intro.en.map((p) => p.replace('{in}', `in ${placeEn}`)) : guide.intro.tr.map((p) => p.replace('{yer}', placeLocTr));
}
