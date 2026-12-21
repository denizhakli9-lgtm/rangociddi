import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowLeft, Ban, CalendarClock, MessageCircle, Send } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { fetchChatBlocked, setChatBlocked } from '@/lib/api';
import { friendlyError } from '@/lib/errors';
import { formatDateTime } from '@/lib/format';
import { useToast } from '@/contexts/ToastContext';
import type { AppointmentChatInfo, AppointmentMessage } from '@/lib/types';
import { announceMessagesRead, type ChatRole } from '@/lib/appointmentMessages';
import { tx } from '@/i18n/locale';
import { ReportButton } from '@/components/ReportContent';

interface Props {
  appointmentId: string;
  role: ChatRole;
  /** False shows the history read-only. */
  canSend: boolean;
  /** Name of the other side, shown on their messages. */
  otherName: string;
  /** Called after the other side's messages were marked read, so badges can refresh. */
  onRead?: () => void;
  /** Which booking the conversation is about, shown in the header (from appointment_chat_info). */
  info?: Pick<AppointmentChatInfo, 'title' | 'service_name' | 'starts_at' | 'booking_code'> | null;
  /** Customer only: opens the existing reschedule flow (shown when rescheduling is allowed). */
  onReschedule?: () => void;
  /** Shows a back button in the header (full-screen chat on small screens). */
  onClose?: () => void;
  /** Grow to the parent's height instead of the compact inline size. */
  fill?: boolean;
  className?: string;
}

export function AppointmentChat({ appointmentId, role, canSend, otherName, onRead, info, onReschedule, onClose, fill = false, className = '' }: Props) {
  const { toast } = useToast();
  const [messages, setMessages] = useState<AppointmentMessage[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  // Whether this user blocked the other side; null while unknown (or before the migration exists),
  // in which case the block control is not offered.
  const [blocked, setBlocked] = useState<boolean | null>(null);
  const [confirmBlock, setConfirmBlock] = useState(false);
  const [blocking, setBlocking] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const onReadRef = useRef(onRead);
  onReadRef.current = onRead;
  // Touch screens, while the message field has focus (on-screen keyboard up): the notices around the
  // list shrink to one line or hide, so the messages keep the little height that is left.
  const [typing, setTyping] = useState(false);
  const blurTimer = useRef<number | undefined>(undefined);
  // Whether the list shows its newest message; kept when the list gets shorter.
  const atBottom = useRef(true);

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from('appointment_messages')
      .select('id, appointment_id, sender_role, body, read_at, created_at')
      .eq('appointment_id', appointmentId)
      // The newest 300, so a long conversation still shows (and marks read) its latest messages.
      .order('created_at', { ascending: false })
      .limit(300);
    if (error) {
      setFailed(true);
      return;
    }
    setFailed(false);
    const rows = ((data ?? []) as AppointmentMessage[]).reverse();
    setMessages(rows);
    if (rows.some((m) => m.sender_role !== role && !m.read_at)) {
      const { error: markError } = await supabase.rpc('mark_appointment_messages_read', { p_appointment: appointmentId });
      if (!markError) {
        onReadRef.current?.();
        announceMessagesRead();
      }
    }
  }, [appointmentId, role]);

  useEffect(() => {
    setMessages(null);
    void load();
    // New messages arrive over realtime; the poll is a fallback for dropped connections.
    const timer = window.setInterval(() => void load(), 15000);
    const channel = supabase
      .channel(`appointment-messages:${appointmentId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'appointment_messages', filter: `appointment_id=eq.${appointmentId}` }, () => void load())
      .subscribe();
    return () => {
      window.clearInterval(timer);
      void supabase.removeChannel(channel);
    };
  }, [appointmentId, load]);

  useEffect(() => {
    let alive = true;
    setBlocked(null);
    setConfirmBlock(false);
    fetchChatBlocked(appointmentId).then(
      (value) => alive && setBlocked(value),
      () => alive && setBlocked(null),
    );
    return () => {
      alive = false;
    };
  }, [appointmentId]);

  const changeBlock = async (next: boolean) => {
    setBlocking(true);
    try {
      await setChatBlocked(appointmentId, next);
      setBlocked(next);
      setConfirmBlock(false);
      toast(
        next
          ? tx('Engellendi. Bu kişinin mesajları artık size iletilmeyecek.', 'Blocked. Their messages will no longer reach you.')
          : tx('Engel kaldırıldı.', 'Unblocked.'),
        'success',
      );
      await load();
    } catch (err) {
      toast(friendlyError(err), 'error');
    } finally {
      setBlocking(false);
    }
  };

  // The server no longer returns a blocked user's messages; the filter also covers the moment
  // right after blocking, before the list is reloaded.
  const visible = blocked && messages ? messages.filter((m) => m.sender_role === role) : messages;

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages?.length]);

  // The keyboard shrinks the WebView (and with it the list) without a scroll event: stay on the newest
  // message if the list was showing it, instead of letting it slide out of view below.
  useEffect(() => {
    const el = listRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const onScroll = () => {
      atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 32;
    };
    const observer = new ResizeObserver(() => {
      if (atBottom.current) el.scrollTop = el.scrollHeight;
    });
    el.addEventListener('scroll', onScroll, { passive: true });
    observer.observe(el);
    return () => {
      el.removeEventListener('scroll', onScroll);
      observer.disconnect();
    };
  }, []);

  useEffect(() => () => window.clearTimeout(blurTimer.current), []);
  const onFieldFocus = () => {
    window.clearTimeout(blurTimer.current);
    setTyping(window.matchMedia('(pointer: coarse)').matches);
  };
  // The notices grow back a moment later, so the tap that moved the focus (e.g. on "Saati değiştir")
  // lands before the buttons move.
  const onFieldBlur = () => {
    window.clearTimeout(blurTimer.current);
    blurTimer.current = window.setTimeout(() => setTyping(false), 150);
  };

  const send = async (e: FormEvent) => {
    e.preventDefault();
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    try {
      const { error } = await supabase.rpc('send_appointment_message', { p_appointment: appointmentId, p_body: body });
      if (error) throw error;
      setText('');
      await load();
    } catch (err) {
      toast(friendlyError(err), 'error');
    } finally {
      setSending(false);
    }
  };

  return (
    <section
      className={`flex flex-col border-line bg-ink/40 ${fill ? 'h-full min-h-0 sm:rounded-xl sm:border' : 'rounded-xl border'} ${className}`}
      aria-label={tx('Randevu mesajları', 'Booking messages')}
    >
      {/* The small controls of the chat keep their look; their before: layers make them 44-48px to tap. */}
      <header className="flex items-center gap-2 border-b border-line px-3 py-2">
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label={tx('Mesajları kapat', 'Close messages')}
            className="relative -my-1 -ml-1 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-mist transition-colors before:absolute before:-inset-1.5 hover:bg-white/5 hover:text-white"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
        )}
        {info ? (
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-white">{info.title}</p>
            <p className="truncate text-[11px] text-mist-2">
              {info.service_name} · {formatDateTime(info.starts_at)} · <span className="font-mono tracking-wider">{info.booking_code}</span>
            </p>
          </div>
        ) : (
          <>
            <MessageCircle className="h-3.5 w-3.5 text-gold-400" />
            <p className="text-xs font-medium text-white">{tx('Mesajlar', 'Messages')}</p>
            <p className="ml-auto truncate text-[10px] text-mist-2">{otherName}</p>
          </>
        )}
        {blocked === false && !confirmBlock && (
          <button
            type="button"
            onClick={() => setConfirmBlock(true)}
            className="relative -my-1.5 inline-flex min-h-8 shrink-0 items-center gap-1 px-1 text-[10px] text-mist-2 transition-colors before:absolute before:-inset-x-1 before:-inset-y-1.5 hover:text-white"
          >
            <Ban className="h-3 w-3" />
            {tx('Engelle', 'Block')}
          </button>
        )}
      </header>

      {confirmBlock && (
        <div className="flex flex-wrap items-center gap-2 border-b border-line bg-coal-2 px-3 py-2">
          <p className="min-w-0 flex-1 text-[11px] leading-snug text-mist">
            {tx(`${otherName} engellensin mi? Mesajları size iletilmez ve birbirinize yazamazsınız. Randevunuz etkilenmez.`, `Block ${otherName}? Their messages will not reach you and neither of you can write. Your booking is not affected.`)}
          </p>
          <button type="button" onClick={() => setConfirmBlock(false)} className="relative min-h-8 px-1 text-[11px] text-mist-2 before:absolute before:-inset-x-1 before:-inset-y-1.5 hover:text-white">
            {tx('Vazgeç', 'Cancel')}
          </button>
          <button
            type="button"
            disabled={blocking}
            onClick={() => void changeBlock(true)}
            className="relative min-h-8 rounded-lg border border-error-500/40 px-2.5 py-1 text-[11px] font-medium text-error-300 transition-colors before:absolute before:-inset-x-1 before:-inset-y-2 hover:bg-error-500/10 disabled:opacity-50"
          >
            {tx('Engelle', 'Block')}
          </button>
        </div>
      )}

      {canSend && !blocked && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-line px-3 py-2">
          <p className="flex min-w-0 flex-1 items-start gap-1.5 text-[11px] leading-snug text-mist-2">
            <CalendarClock className="mt-px h-3.5 w-3.5 shrink-0 text-gold-400" />
            {typing ? (
              <span className="min-w-0 truncate">
                {role === 'customer'
                  ? tx('Saat yalnızca Rango üzerinden değişir.', 'The time only changes on Rango.')
                  : tx('Saati müşteri Rango üzerinden değiştirebilir.', 'The customer can change the time on Rango.')}
              </span>
            ) : (
              <span>
                {role === 'customer'
                  ? tx('Sohbette yeni bir saatte anlaşmanız randevunuzu değiştirmez; saati Rango üzerinden değiştirmeniz gerekir.', 'Agreeing on a new time in the chat does not change your booking; the time must be changed on Rango.')
                  : tx('Sohbette yeni bir saatte anlaşmak randevuyu değiştirmez; saati müşteri Rango üzerinden değiştirebilir.', 'Agreeing on a new time in the chat does not change the booking; the customer can change the time on Rango.')}
              </span>
            )}
          </p>
          {onReschedule && (
            <button
              type="button"
              onClick={onReschedule}
              className="relative inline-flex min-h-8 shrink-0 items-center gap-1 rounded-lg border border-line px-2.5 text-[11px] font-medium text-white transition before:absolute before:inset-x-0 before:-inset-y-2 hover:border-white/30"
            >
              {tx('Saati değiştir', 'Change time')}
            </button>
          )}
        </div>
      )}

      <div
        ref={listRef}
        className={`min-h-[4.5rem] space-y-2 overflow-y-auto px-3 py-3 ${fill ? 'flex-1' : 'max-h-56'}`}
        aria-live="polite"
      >
        {failed ? (
          <p className="text-xs text-error-300">{tx('Mesajlar yüklenemedi.', 'Messages could not be loaded.')}</p>
        ) : messages === null ? (
          <p className="text-xs text-mist-2">{tx('Yükleniyor…', 'Loading…')}</p>
        ) : visible === null ? null : !visible.length ? (
          <p className="text-xs text-mist-2">
            {blocked
              ? tx('Bu kişiyi engellediniz; mesajları size gösterilmez.', 'You blocked this person; their messages are hidden.')
              : canSend
              ? role === 'customer'
                ? tx('Randevunuzla ilgili işletmeye buradan yazabilirsiniz.', 'You can write to the business about your booking here.')
                : tx('Randevuyla ilgili müşteriye buradan yazabilirsiniz.', 'You can write to the customer about this booking here.')
              : tx('Bu randevu için mesaj yok.', 'No messages for this booking.')}
          </p>
        ) : (
          visible.map((m) => {
            const mine = m.sender_role === role;
            return (
              <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                <div className={`max-w-[85%] rounded-2xl px-3 py-2 ${mine ? 'rounded-br-sm bg-gold-500/15 text-white' : 'rounded-bl-sm border border-line bg-coal-2 text-white'}`}>
                  <p className="whitespace-pre-wrap break-words text-sm leading-snug">{m.body}</p>
                  <div className="mt-1 flex items-center gap-2 text-[10px] text-mist-2">
                    <span>{mine ? tx('Siz', 'You') : otherName} · {formatDateTime(m.created_at)}</span>
                    {!mine && <ReportButton targetType="message" targetId={m.id} iconOnly className="relative -m-1.5 ml-auto inline-flex h-8 w-8 items-center justify-center rounded text-mist-3 transition-colors before:absolute before:-inset-1.5 hover:text-white" />}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {blocked ? (
        <div className="flex items-center gap-2 border-t border-line px-3 py-2">
          <p className="min-w-0 flex-1 text-[11px] text-mist-2">{tx(`${otherName} engellendi.`, `${otherName} is blocked.`)}</p>
          <button
            type="button"
            disabled={blocking}
            onClick={() => void changeBlock(false)}
            className="relative shrink-0 text-[11px] font-medium text-white underline underline-offset-2 before:absolute before:-inset-x-2 before:-inset-y-3.5 disabled:opacity-50"
          >
            {tx('Engeli kaldır', 'Unblock')}
          </button>
        </div>
      ) : canSend ? (
        <form onSubmit={send} className="flex items-end gap-2 border-t border-line p-2">
          <label htmlFor={`chat-${appointmentId}`} className="sr-only">{tx('Mesajınız', 'Your message')}</label>
          <textarea
            id={`chat-${appointmentId}`}
            rows={1}
            maxLength={1000}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onFocus={onFieldFocus}
            onBlur={onFieldBlur}
            aria-describedby={`chat-note-${appointmentId}`}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                const form = e.currentTarget.form;
                // requestSubmit arrived in Safari 16 (the iOS app supports 15): without it, a submit
                // event reaches the same onSubmit handler.
                if (typeof form?.requestSubmit === 'function') form.requestSubmit();
                else form?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
              }
            }}
            placeholder={tx('Mesaj yazın…', 'Write a message…')}
            className="input min-h-10 flex-1 resize-none py-2 text-sm"
          />
          <button
            type="submit"
            disabled={!text.trim() || sending}
            aria-label={tx('Gönder', 'Send')}
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary text-primary-fg transition hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Send className="h-4 w-4" />
          </button>
        </form>
      ) : (
        <p className="border-t border-line px-3 py-2 text-[11px] text-mist-2">
          {tx('Bu randevu için mesajlaşma kapandı.', 'Messaging is closed for this booking.')}
        </p>
      )}
      {canSend && !blocked && (
        // Hidden (not removed) while typing on a touch screen: it still describes the message field.
        <p id={`chat-note-${appointmentId}`} className={`px-3 pb-2 text-[10px] leading-relaxed text-mist-3 ${typing ? 'hidden' : ''}`}>
          {tx('Kart, şifre veya kimlik bilgisi paylaşmayın. Anlaşmazlık durumunda mesajlar Rango tarafından incelenebilir.', 'Do not share card, password or ID details. Messages may be reviewed by Rango in case of a dispute.')}
        </p>
      )}
    </section>
  );
}
