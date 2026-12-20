import { CategoryOptions, ExtraCategoriesField, MAX_EXTRA_CATEGORIES } from './ExtraCategoriesField';
import { Input, Select, Textarea } from '@/components/ui/Field';
import { REGISTRATION_CITIES, cityByName, cityOrDefault, districtsByName, findCityDistrict } from '@/lib/cities';
import { locativeTr } from '@/lib/seo/places';
import { useOpenCities } from '@/lib/useOpenCities';
import { isEmail, isPhone } from '@/lib/validation';
import type { Category, GenderFocus } from '@/lib/types';

export interface BasicsForm {
  name: string;
  category_id: string;
  /** Categories besides the primary one (ExtraCategoriesField). */
  extra_category_ids: string[];
  city: string;
  district: string;
  address: string;
  phone: string;
  email: string;
  description: string;
  gender_focus: GenderFocus;
}

export type BasicsErrors = Partial<Record<keyof BasicsForm, string>>;

/**
 * `contact: false` while the business's phone and e-mail are not loaded (they come from
 * business_private_contact, not the list columns): those fields are then neither checked nor saved.
 */
export function validateBasics(f: BasicsForm, { contact = true }: { contact?: boolean } = {}): BasicsErrors {
  const e: BasicsErrors = {};
  if (f.name.trim().length < 2) e.name = 'İşletme adı en az 2 karakter olmalıdır.';
  if (!f.category_id) e.category_id = 'Bir kategori seçin.';
  if (f.extra_category_ids.length > MAX_EXTRA_CATEGORIES) e.extra_category_ids = `En fazla ${MAX_EXTRA_CATEGORIES} ek kategori seçebilirsiniz.`;
  if (!f.city) e.city = 'Bir şehir seçin.';
  if (!f.district || !findCityDistrict(f.city, f.district)) e.district = 'Bir ilçe seçin.';
  if (f.address.trim().length < 5) e.address = 'Açık adres girin.';
  if (contact && !isPhone(f.phone)) e.phone = 'Geçerli bir telefon numarası girin.';
  if (contact && f.email && !isEmail(f.email)) e.email = 'Geçerli bir e-posta adresi girin.';
  if (f.description.length > 1000) e.description = 'Açıklama en fazla 1000 karakter olabilir.';
  return e;
}

/**
 * The coordinates saved for a business without a pin: its district's centre. A district whose
 * position is not known (src/lib/cities.ts) saves none, rather than the city centre, which can be
 * far from the business; the business then shows no distance until the owner adds a pin.
 */
export function districtCoords(city: string, name: string): { latitude: number | null; longitude: number | null } | null {
  const d = findCityDistrict(city, name);
  if (!d) return null;
  return d.approx ? { latitude: null, longitude: null } : { latitude: d.lat, longitude: d.lng };
}

interface Props {
  form: BasicsForm;
  errors: BasicsErrors;
  categories: Category[];
  onChange: <K extends keyof BasicsForm>(key: K, value: BasicsForm[K]) => void;
  /** Set while the phone and e-mail are loading or failed to load: both inputs are locked and show this note. */
  contactNote?: string;
}

export function BasicsFields({ form, errors, categories, onChange, contactNote }: Props) {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      <div className="sm:col-span-2">
        <Input label="İşletme adı" name="name" value={form.name} error={errors.name} maxLength={80} onChange={(e) => onChange('name', e.target.value)} placeholder="ör. Atelier Nova Kuaför" />
      </div>
      <Select
        label="Ana kategori"
        name="category_id"
        value={form.category_id}
        error={errors.category_id}
        onChange={(e) => {
          const primary = e.target.value;
          onChange('category_id', primary);
          // The primary category is never also an extra one.
          if (form.extra_category_ids.includes(primary)) onChange('extra_category_ids', form.extra_category_ids.filter((id) => id !== primary));
        }}
      >
        <option value="">Seçin</option>
        <CategoryOptions categories={categories} />
      </Select>
      <Select label="Hizmet verilen müşteri" name="gender_focus" value={form.gender_focus} onChange={(e) => onChange('gender_focus', e.target.value as GenderFocus)}>
        <option value="unisex">Kadın & Erkek</option>
        <option value="female">Kadın</option>
        <option value="male">Erkek</option>
      </Select>
      <div className="sm:col-span-2">
        <ExtraCategoriesField categories={categories} primaryId={form.category_id} value={form.extra_category_ids} onChange={(ids) => onChange('extra_category_ids', ids)} />
        {errors.extra_category_ids && <p className="mt-1.5 text-xs text-error-300">{errors.extra_category_ids}</p>}
      </div>
      <CitySelect value={form.city} error={errors.city} onChange={(city) => { onChange('city', city); onChange('district', ''); }} />
      <Select label={`İlçe / semt (${form.city || 'önce şehir seçin'})`} name="district" value={form.district} error={errors.district} disabled={!form.city} onChange={(e) => onChange('district', e.target.value)}>
        <option value="">Seçin</option>
        {districtsByName(cityOrDefault(form.city)).map((d) => (
          <option key={d.name} value={d.name}>
            {d.name}
          </option>
        ))}
      </Select>
      <Input label="Telefon" name="phone" type="tel" value={form.phone} error={errors.phone} hint={contactNote} disabled={!!contactNote} onChange={(e) => onChange('phone', e.target.value)} placeholder="0232 123 45 67" />
      <div className="sm:col-span-2">
        <Input label="Açık adres" name="address" value={form.address} error={errors.address} maxLength={200} onChange={(e) => onChange('address', e.target.value)} placeholder="Mahalle, cadde, no" />
      </div>
      <div className="sm:col-span-2">
        <Input label="E-posta (isteğe bağlı)" name="email" type="email" value={form.email} error={errors.email} hint={contactNote} disabled={!!contactNote} onChange={(e) => onChange('email', e.target.value)} />
      </div>
      <div className="sm:col-span-2">
        <Textarea
          label="Açıklama"
          name="description"
          value={form.description}
          error={errors.description}
          hint={`${form.description.length}/1000`}
          maxLength={1000}
          onChange={(e) => onChange('description', e.target.value)}
          placeholder="İşletmenizi, deneyiminizi ve sizi farklı kılan detayları anlatın."
        />
      </div>
    </div>
  );
}

/**
 * Türkiye's 81 provinces in alphabetical order: businesses can sign up in any of them. A business
 * in a city without live businesses yet is among the first there; it is listed to that city's
 * customers as soon as it is approved.
 */
export function CitySelect({ value, error, onChange }: { value: string; error?: string; onChange: (city: string) => void }) {
  const current = cityByName(value);
  const { isOpen } = useOpenCities();
  const hint = !current
    ? 'Türkiye’nin 81 ilinden kayıt olabilirsiniz.'
    : isOpen(current)
      ? undefined
      : `${locativeTr(current.name)} ilk işletmelerden biri olursunuz; onaylandığınızda ${locativeTr(current.name)}ki müşterilere listelenirsiniz.`;
  return (
    <Select label="Şehir" name="city" value={current?.name ?? value} error={error} hint={hint} onChange={(e) => onChange(e.target.value)}>
      <option value="">Seçin</option>
      {REGISTRATION_CITIES.map((c) => (
        <option key={c.name} value={c.name}>
          {c.name}
        </option>
      ))}
    </Select>
  );
}
