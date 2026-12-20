import { useEffect, useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { tx } from '@/i18n/locale';
import { lockBodyScroll } from '@/lib/scroll';

interface Props {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}

/** Open modals, the topmost last: only that one keeps Tab inside itself. */
const openDialogs: HTMLElement[] = [];

/** What Tab can reach inside the dialog, in order (of a radio group only the checked or the first radio). */
function tabbables(root: HTMLElement): HTMLElement[] {
  const items = [
    ...root.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), iframe, summary, [contenteditable=""], [contenteditable="true"], [tabindex]',
    ),
  ].filter((el) => el.tabIndex >= 0 && !el.closest('[inert], fieldset[disabled]') && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden');
  const group = (el: HTMLElement) => (el instanceof HTMLInputElement && el.type === 'radio' && el.name ? el.name : null);
  const checked = new Set(items.filter((el) => (el as HTMLInputElement).checked && group(el)).map(group));
  const seen = new Set<string>();
  return items.filter((el) => {
    const g = group(el);
    if (!g) return true;
    if (checked.has(g)) return (el as HTMLInputElement).checked;
    if (seen.has(g)) return false;
    seen.add(g);
    return true;
  });
}

export function Modal({ open, onClose, title, subtitle, children, footer, wide }: Props) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  // Where focus goes back to on close. Taken while the open modal is first rendered: by the time
  // effects run, an autoFocus field inside it has already taken focus.
  const returnFocus = useRef<Element | null>(null);
  const wasOpen = useRef(false);
  if (open !== wasOpen.current) {
    wasOpen.current = open;
    if (open && typeof document !== 'undefined') returnFocus.current = document.activeElement;
  }

  // Focus: into the dialog on open (unless a field inside already took it), kept inside while
  // tabbing, and back to where it was on close.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!open || !dialog) return;
    openDialogs.push(dialog);
    // The container itself (tabIndex -1): no field gets focus, so iOS opens no keyboard.
    if (!dialog.contains(document.activeElement)) dialog.focus({ preventScroll: true });
    const onTab = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || e.defaultPrevented || openDialogs[openDialogs.length - 1] !== dialog) return;
      const active = document.activeElement;
      // Focus in another kind of dialog (the city prompt) is left to that dialog.
      if (active && !dialog.contains(active) && active.closest('[aria-modal="true"]')) return;
      const items = tabbables(dialog);
      const first = items[0];
      const last = items[items.length - 1];
      const inside = !!active && dialog.contains(active) && active !== dialog;
      if (!first) {
        e.preventDefault();
        dialog.focus({ preventScroll: true });
      } else if (!inside || active === (e.shiftKey ? first : last)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      }
    };
    document.addEventListener('keydown', onTab);
    return () => {
      document.removeEventListener('keydown', onTab);
      const i = openDialogs.lastIndexOf(dialog);
      if (i >= 0) openDialogs.splice(i, 1);
      // Still on screen: React StrictMode re-running the effect in development, nothing closed.
      if (dialog.isConnected) return;
      // Closing moved focus to <body>; unless something else has taken it since, give it back.
      const back = returnFocus.current;
      returnFocus.current = null;
      const active = document.activeElement;
      if (back instanceof HTMLElement && back.isConnected && (!active || active === document.body)) back.focus({ preventScroll: true });
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // Only the topmost dialog closes: a modal opened from another one is rendered later (as in
      // AppointmentDetail's full-screen chat). The Android back gesture arrives here as Escape too.
      const dialogs = document.querySelectorAll('[role="dialog"]');
      if (dialogs[dialogs.length - 1] === dialogRef.current) onClose();
    };
    document.addEventListener('keydown', onKey);
    const unlock = lockBodyScroll();
    return () => {
      document.removeEventListener('keydown', onKey);
      unlock();
    };
  }, [open, onClose]);

  if (!open || typeof document === 'undefined') return null;

  // Rendered into <body>: a modal opened from a blurred or transformed bar (backdrop-filter makes it the
  // containing block of fixed children) would otherwise be sized to that bar and stacked under the header.
  // A modal opened later is appended later, so nested modals still stack above the one that opened them.
  // data-vv-fit: with the iOS keyboard up the modal covers only the part of the screen above it
  // (src/index.css), and the sheet's height and bottom padding follow ([.kb-fit_&] classes).
  return createPortal(
    <div
      ref={dialogRef}
      tabIndex={-1}
      data-vv-fit=""
      className="fixed inset-0 z-[90] flex items-end justify-center outline-none sm:items-center sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
    >
      <div className="absolute inset-0 animate-fade-in bg-black/60" onClick={onClose} />
      <div
        className={`relative flex max-h-[92vh] w-full animate-slide-up flex-col rounded-t-2xl border border-line bg-coal pb-[env(safe-area-inset-bottom)] shadow-pop supports-[height:100dvh]:max-h-[min(92dvh,calc(100dvh-env(safe-area-inset-top)-0.5rem))] sm:animate-scale-in sm:rounded-2xl sm:pb-0 [.kb-fit_&]:max-h-[calc(var(--vvh)-env(safe-area-inset-top)-0.5rem)] [.kb-fit_&]:pb-0 sm:[.kb-fit_&]:max-h-[calc(var(--vvh)-3rem)] ${wide ? 'sm:max-w-2xl' : 'sm:max-w-lg'}`}
      >
        <div className="flex items-start justify-between gap-4 border-b border-line px-6 pb-4 pt-5">
          <div>
            <h2 id={titleId} className="text-lg font-semibold leading-snug text-white">{title}</h2>
            {subtitle && <p className="mt-1 text-sm text-mist-2">{subtitle}</p>}
          </div>
          {/* 36px to look at, 48px to tap (the before: layer). */}
          <button
            onClick={onClose}
            className="relative -mr-2 -mt-1 rounded-lg p-2 text-mist-2 transition before:absolute before:-inset-1.5 hover:bg-white/5 hover:text-white"
            aria-label={tx('Kapat', 'Close')}
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto overscroll-contain px-6 py-5">{children}</div>
        {/* Bare buttons line up on the right with a gap; a caller's own wrapper <div> keeps the full width it had. */}
        {footer && <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line px-6 py-4 [&>div]:w-full">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}
