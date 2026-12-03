import { ImagePlus, X } from 'lucide-react';
import { safeImageUrl } from '@/lib/safeUrl';
import { placeholderCover, sectorChoiceSrc } from '@/lib/placeholderImages';
import { PlaceholderTag } from '@/components/ui/PlaceholderTag';
import { Spinner } from '@/components/ui/Feedback';
import type { Category } from '@/lib/types';
import { SectorCoverPicker } from './SectorCoverPicker';
import type { useImageUpload } from './useImageUpload';
import { MAX_GALLERY, type BusinessMedia } from './businessMedia';

type Upload = ReturnType<typeof useImageUpload>;

interface Props {
  businessId: string;
  category: Category | undefined;
  media: BusinessMedia;
  onChange: (update: (m: BusinessMedia) => BusinessMedia) => void;
  upload: Upload['upload'];
  uploading: Upload['uploading'];
  /** Someone other than the owner is editing (field agent or admin): the texts speak about "the business". */
  onBehalf?: boolean;
  /** While the screen saves: every button, picker and file input is inert, so nothing changed meanwhile is lost. */
  disabled?: boolean;
}

/**
 * Logo, cover and gallery of a business. Uploads go straight to storage; nothing is saved to the
 * business until the screen around it saves `media` (owner profile, or the Fotoğraflar tab of the
 * field and admin panels).
 */
export function BusinessMediaEditor({ businessId, category, media, onChange, upload, uploading, onBehalf = false, disabled = false }: Props) {
  // Media URLs are writable through the REST API; only trusted storage/seed hosts are rendered.
  const coverSrc = safeImageUrl(media.cover_url);
  // Until a cover is uploaded, customers see a labelled photo from the business's sector.
  const sectorCover = sectorChoiceSrc(media.cover_url) ?? placeholderCover(businessId, category);
  const logoSrc = safeImageUrl(media.logo_url);

  return (
    <section className="card p-6">
      {/* fieldset disabled also disables the file inputs inside the labels and the cover picker's buttons. */}
      <fieldset disabled={disabled} aria-busy={disabled || undefined} className={`min-w-0 transition-opacity ${disabled ? 'opacity-60' : ''}`}>
      <h2 className="mb-1 text-base font-semibold text-white">Görseller</h2>
      <p className="mb-5 text-xs text-mist-2">JPG, PNG veya WebP · en fazla 5 MB</p>
      <div className="relative mb-6 overflow-hidden rounded-2xl border border-line bg-ink/60">
        <div className="relative aspect-[16/6] w-full">
          {coverSrc ? (
            <img src={coverSrc} alt="Kapak" className="h-full w-full object-cover" />
          ) : (
            <>
              <img src={sectorCover} alt="" className="h-full w-full object-cover" />
              <PlaceholderTag className="left-auto right-3 top-3" />
            </>
          )}
        </div>
        <label className="absolute bottom-3 right-3 inline-flex cursor-pointer items-center gap-2 rounded-xl bg-ink/80 px-3 py-2 text-xs text-white backdrop-blur transition hover:bg-ink">
          {uploading === 'cover' ? <Spinner className="h-3.5 w-3.5" /> : <ImagePlus className="h-3.5 w-3.5" />} Kapak değiştir
          <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={async (e) => { const url = await upload(e.target.files?.[0], 'cover'); if (url) onChange((m) => ({ ...m, cover_url: url })); e.target.value = ''; }} />
        </label>
        <label className="absolute -bottom-0 left-4 mb-3 grid h-20 w-20 cursor-pointer place-items-center overflow-hidden rounded-2xl border-2 border-gold-500/50 bg-coal shadow-xl">
          {uploading === 'logo' ? <Spinner className="h-5 w-5" /> : logoSrc ? <img src={logoSrc} alt="Logo" className="h-full w-full object-cover" /> : <span className="text-center text-[10px] text-mist-2">Logo ekle</span>}
          <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={async (e) => { const url = await upload(e.target.files?.[0], 'logo'); if (url) onChange((m) => ({ ...m, logo_url: url })); e.target.value = ''; }} />
        </label>
      </div>
      {/* Any stored value can be cleared, also one that cannot be shown (not from a trusted host). A
          sector cover choice is replaced through the picker below instead. */}
      {(media.logo_url || coverSrc) && (
        <div className="-mt-3 mb-5 flex flex-wrap gap-x-4 gap-y-1">
          {media.logo_url && (
            <button type="button" onClick={() => onChange((m) => ({ ...m, logo_url: null }))} className="text-xs text-mist-2 underline-offset-2 transition hover:text-white hover:underline">
              Logoyu kaldır
            </button>
          )}
          {coverSrc && (
            <button type="button" onClick={() => onChange((m) => ({ ...m, cover_url: null }))} className="text-xs text-mist-2 underline-offset-2 transition hover:text-white hover:underline">
              Kapak fotoğrafını kaldır
            </button>
          )}
        </div>
      )}
      {!coverSrc && (
        <div className="-mt-2 mb-5 rounded-xl border border-line bg-gold-500/5 p-4">
          <p className="mb-3 text-xs leading-relaxed text-mist">
            {onBehalf
              ? 'İşletmenin kendi kapak fotoğrafı yüklenene kadar sektöre özel hazır görsellerden biri gösterilir. Uygun olanı seçip kaydedin ya da “Kapak değiştir” ile salonun kendi fotoğrafını yükleyin.'
              : 'Kendi kapak fotoğrafınızı yükleyene kadar sektörünüze özel hazır görsellerden biri gösterilir. Beğendiğinizi seçip kaydedin; “Kapak değiştir” ile dilediğiniz zaman işletmenizin kendi fotoğrafını yükleyebilirsiniz.'}
          </p>
          <SectorCoverPicker category={category} value={media.cover_url} onChange={(v) => onChange((m) => ({ ...m, cover_url: v }))} />
        </div>
      )}
      <p className="mb-3 text-xs font-medium tracking-wide text-mist">Galeri ({media.gallery.length}/{MAX_GALLERY})</p>
      <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-6">
        {media.gallery.map((url) => {
          const src = safeImageUrl(url);
          return (
            <div key={url} className="group relative aspect-square overflow-hidden rounded-xl border border-line">
              {src ? (
                <img src={src} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
              ) : (
                <div className="grid h-full place-items-center bg-coal-3 p-2 text-center text-[10px] text-mist-3">Görsel gösterilemiyor</div>
              )}
              <button type="button" aria-label="Görseli kaldır" onClick={() => onChange((m) => ({ ...m, gallery: m.gallery.filter((g) => g !== url) }))} className="absolute right-1.5 top-1.5 grid h-7 w-7 place-items-center rounded-full bg-ink/80 text-white opacity-100 transition focus-visible:opacity-100 can-hover:opacity-0 group-hover:opacity-100">
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          );
        })}
        {media.gallery.length < MAX_GALLERY && (
          <label className="grid aspect-square cursor-pointer place-items-center rounded-xl border border-dashed border-line text-mist-2 transition hover:border-white/30 hover:text-gold-300">
            {uploading === 'gallery' ? <Spinner className="h-5 w-5" /> : <ImagePlus className="h-5 w-5" />}
            <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={async (e) => { const url = await upload(e.target.files?.[0], 'gallery'); if (url) onChange((m) => ({ ...m, gallery: [...m.gallery, url].slice(0, MAX_GALLERY) })); e.target.value = ''; }} />
          </label>
        )}
      </div>
      </fieldset>
    </section>
  );
}
