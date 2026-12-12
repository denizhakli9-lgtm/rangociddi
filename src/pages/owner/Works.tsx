import { useRef, useState } from 'react';
import { ImagePlus, Images, Info, Trash2 } from 'lucide-react';
import { useAsync } from '@/lib/useAsync';
import {
  addBusinessWork,
  deleteBusinessWork,
  discardWorkFile,
  fetchBusinessWorks,
  updateBusinessWorkCaption,
  MAX_WORKS,
  MAX_WORK_CAPTION,
  type BusinessWork,
} from '@/lib/works';
import { safeImageUrl } from '@/lib/safeUrl';
import { friendlyError } from '@/lib/errors';
import { useToast } from '@/contexts/ToastContext';
import { Button } from '@/components/ui/Button';
import { EmptyState, ErrorState, Spinner } from '@/components/ui/Feedback';
import { Modal } from '@/components/ui/Modal';
import { PageHeader } from '@/components/layout/PageHeader';
import { useOwnerBusiness } from './OwnerContext';
import { useImageUpload } from './useImageUpload';

/** One photo with its caption; the caption is saved when the field loses focus. */
function WorkTile({ work, onCaption, onRemove }: { work: BusinessWork; onCaption: (caption: string) => void; onRemove: () => void }) {
  const { toast } = useToast();
  const [caption, setCaption] = useState(work.caption);
  const [saving, setSaving] = useState(false);
  const src = safeImageUrl(work.image_url);

  const save = async () => {
    const next = caption.trim();
    setCaption(next);
    if (next === work.caption) return;
    setSaving(true);
    try {
      await updateBusinessWorkCaption(work.id, next);
      onCaption(next);
    } catch (e) {
      setCaption(work.caption);
      toast(friendlyError(e), 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <li className="overflow-hidden rounded-2xl border border-line bg-coal">
      <div className="relative aspect-square bg-coal-3">
        {src ? (
          <img src={src} alt={work.caption || 'Çalışma fotoğrafı'} loading="lazy" decoding="async" className="h-full w-full object-cover" />
        ) : (
          <div className="grid h-full place-items-center p-2 text-center text-[11px] text-mist-3">Görsel gösterilemiyor</div>
        )}
        <button
          type="button"
          aria-label="Fotoğrafı sil"
          onClick={onRemove}
          className="absolute right-2 top-2 grid h-9 w-9 place-items-center rounded-full bg-ink/80 text-white transition hover:bg-ink"
        >
          <Trash2 className="h-4 w-4" />
        </button>
      </div>
      <div className="p-2">
        <input
          value={caption}
          onChange={(e) => setCaption(e.target.value)}
          onBlur={save}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
          }}
          maxLength={MAX_WORK_CAPTION}
          disabled={saving}
          placeholder="Açıklama ekleyin (isteğe bağlı)"
          aria-label="Fotoğraf açıklaması"
          className="w-full rounded-lg border border-transparent bg-transparent px-2 py-1.5 text-[13px] text-white placeholder:text-mist-3 hover:border-line focus:border-line focus:outline-none disabled:opacity-60"
        />
      </div>
    </li>
  );
}

/** Owner panel: photos of the jobs the business did. Shown on the business page under "Çalışmalar". */
export default function Works() {
  const { business } = useOwnerBusiness();
  const { toast } = useToast();
  const { upload } = useImageUpload(business.id);
  const { data, loading, error, reload, setData } = useAsync(() => fetchBusinessWorks(business.id), [business.id]);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [removing, setRemoving] = useState<BusinessWork | null>(null);
  const [deleting, setDeleting] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const works = data ?? [];
  const left = MAX_WORKS - works.length;
  const pick = () => inputRef.current?.click();

  const addFiles = async (files: File[]) => {
    if (!files.length) return;
    const picked = files.slice(0, Math.max(0, left));
    if (picked.length < files.length) {
      toast(
        picked.length
          ? `En fazla ${MAX_WORKS} fotoğraf ekleyebilirsiniz; ilk ${picked.length} fotoğraf yükleniyor.`
          : `En fazla ${MAX_WORKS} fotoğraf ekleyebilirsiniz. Yenisini eklemek için birini silin.`,
        'info',
      );
    }
    if (!picked.length) return;
    setProgress({ done: 0, total: picked.length });
    let added = 0;
    for (const [i, file] of picked.entries()) {
      // A picture that cannot be read or uploaded is reported by `upload` itself; the rest continue.
      const url = await upload(file, 'work');
      if (url) {
        try {
          const work = await addBusinessWork(business.id, url);
          setData((prev) => [work, ...(prev ?? [])]);
          added += 1;
        } catch (e) {
          discardWorkFile(url);
          toast(friendlyError(e), 'error');
          break;
        }
      }
      setProgress({ done: i + 1, total: picked.length });
    }
    setProgress(null);
    if (added) toast(added === 1 ? 'Fotoğraf eklendi.' : `${added} fotoğraf eklendi.`, 'success');
  };

  const remove = async () => {
    if (!removing) return;
    setDeleting(true);
    try {
      await deleteBusinessWork(removing);
      setData((prev) => (prev ?? []).filter((w) => w.id !== removing.id));
      setRemoving(null);
      toast('Fotoğraf silindi.', 'success');
    } catch (e) {
      toast(friendlyError(e), 'error');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div>
      <PageHeader
        eyebrow="Çalışmalarımız"
        title="Çalışmalarımız"
        text="Yaptığınız işlerin fotoğraflarını ekleyin. Fotoğraflar işletme sayfanızdaki “Çalışmalar” sekmesinde gösterilir; kapak veya galeri fotoğrafınız yoksa sayfanın üst kısmında da yer alır."
        action={
          <Button icon={<ImagePlus className="h-4 w-4" />} onClick={pick} loading={!!progress} disabled={!data || left <= 0}>
            Fotoğraf ekle
          </Button>
        }
      />
      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        multiple
        tabIndex={-1}
        aria-hidden="true"
        className="sr-only"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = '';
          void addFiles(files);
        }}
      />

      {loading && !data ? (
        <div className="grid place-items-center py-16">
          <Spinner />
        </div>
      ) : error && !data ? (
        <ErrorState onRetry={reload} error={error} />
      ) : (
        <>
          <div className="mb-5 flex gap-3 rounded-2xl border border-line bg-coal-2 p-4 text-xs leading-relaxed text-mist">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-gold-400" />
            <p>
              {works.length}/{MAX_WORKS} fotoğraf. JPG, PNG veya WebP seçebilirsiniz; fotoğraflar yüklenirken otomatik küçültülür. Fotoğrafta bir müşteriniz
              tanınabiliyorsa paylaşmadan önce iznini alın.
              {business.status !== 'approved' ? ' Fotoğraflar, işletmeniz onaylandığında sayfanızda görünür.' : ''}
            </p>
          </div>

          {!works.length && !progress ? (
            <EmptyState
              icon={<Images className="h-6 w-6" />}
              title="Henüz fotoğraf eklenmedi"
              text="Yaptığınız işlerden örnekler, müşterilerin sizi seçmesini kolaylaştırır. Her fotoğrafa kısa bir açıklama da yazabilirsiniz."
              action={<Button onClick={pick}>İlk fotoğrafı ekle</Button>}
            />
          ) : (
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {progress && (
                <li className="grid aspect-square place-items-center rounded-2xl border border-dashed border-line text-center text-xs text-mist-2" aria-live="polite">
                  <span className="flex flex-col items-center gap-2">
                    <Spinner className="h-5 w-5" />
                    Yükleniyor {Math.min(progress.done + 1, progress.total)}/{progress.total}
                  </span>
                </li>
              )}
              {works.map((work) => (
                <WorkTile
                  key={work.id}
                  work={work}
                  onCaption={(caption) => setData((prev) => (prev ?? []).map((w) => (w.id === work.id ? { ...w, caption } : w)))}
                  onRemove={() => setRemoving(work)}
                />
              ))}
            </ul>
          )}
        </>
      )}

      <Modal
        open={!!removing}
        onClose={() => !deleting && setRemoving(null)}
        title="Fotoğraf silinsin mi?"
        subtitle={removing?.caption || 'Fotoğraf işletme sayfanızdan kaldırılır.'}
        footer={
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="ghost" disabled={deleting} onClick={() => setRemoving(null)}>
              Vazgeç
            </Button>
            <Button variant="danger" loading={deleting} onClick={remove}>
              Sil
            </Button>
          </div>
        }
      >
        {removing && safeImageUrl(removing.image_url) && (
          <img src={safeImageUrl(removing.image_url) ?? undefined} alt="" className="mx-auto max-h-64 rounded-xl object-contain" />
        )}
      </Modal>
    </div>
  );
}
