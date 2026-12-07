import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import type { Appointment, AppointmentChatInfo, AppointmentMessage } from '@/lib/types';

export type ChatRole = AppointmentMessage['sender_role'];

/** Days after the visit during which the conversation stays open (mirrors send_appointment_message). */
const AFTER_VISIT_DAYS = 7;

/**
 * Messaging opens once the deposit is settled (the booking left pending_payment) and stays
 * open for a week after the visit. The server applies the same rule.
 */
export function canMessage(appt: Pick<Appointment, 'status' | 'ends_at'>, now = Date.now()): boolean {
  if (appt.status === 'pending_approval' || appt.status === 'confirmed') return true;
  if (appt.status === 'completed' || appt.status === 'no_show') {
    return new Date(appt.ends_at).getTime() > now - AFTER_VISIT_DAYS * 86400_000;
  }
  return false;
}

/** Statuses for which a conversation may exist (the deposit was paid at some point). */
export function hasChat(appt: Pick<Appointment, 'status'>): boolean {
  return appt.status !== 'pending_payment';
}

/**
 * Unread message counts per appointment for the signed-in user. Row level security limits the
 * rows to the user's own bookings (customer) or business (owner).
 */
export async function fetchUnreadMessageCounts(role: ChatRole, appointmentIds?: string[]): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  if (appointmentIds && !appointmentIds.length) return counts;
  let q = supabase.from('appointment_messages').select('appointment_id').is('read_at', null).neq('sender_role', role).limit(1000);
  if (appointmentIds) q = q.in('appointment_id', appointmentIds.slice(0, 300));
  const { data, error } = await q;
  // Before the migration runs the table does not exist: show no badges rather than failing the page.
  if (error) return counts;
  for (const row of (data ?? []) as { appointment_id: string }[]) {
    counts.set(row.appointment_id, (counts.get(row.appointment_id) ?? 0) + 1);
  }
  return counts;
}

/** True when a Supabase error says the RPC does not exist yet (older backend). */
function isMissingRpc(error: { code?: string; message?: string } | null | undefined, name: string): boolean {
  if (!error) return false;
  return error.code === 'PGRST202' || error.code === '42883' || new RegExp(`${name}|PGRST202`).test(error.message ?? '');
}

/** True when the server answered VEYRA_NOT_FOUND (not a participant, or no such booking). */
export function isNotFoundError(err: unknown): boolean {
  const message = typeof err === 'object' && err && 'message' in err ? String((err as { message: unknown }).message) : String(err ?? '');
  return /VEYRA_NOT_FOUND/.test(message);
}

/**
 * Chat header and availability for one booking (appointment_chat_info). Never contains the
 * business's phone or e-mail. Throws VEYRA_NOT_FOUND for anyone who is not a participant;
 * returns null on an older backend without the RPC, so callers can fall back to canMessage/hasChat.
 */
export async function fetchChatInfo(appointmentId: string): Promise<AppointmentChatInfo | null> {
  const { data, error } = await supabase.rpc('appointment_chat_info', { p_appointment: appointmentId });
  if (error) {
    if (isMissingRpc(error, 'appointment_chat_info')) return null;
    throw error;
  }
  if (!data) return null;
  const info = data as AppointmentChatInfo;
  return { ...info, unread: Number(info.unread ?? 0) };
}

/**
 * Unread message counts per appointment for the signed-in user, from unread_message_counts
 * (customer or owner, decided by the server). Falls back to the table query on an older backend.
 */
export async function fetchUnreadCounts(role: ChatRole): Promise<Map<string, number>> {
  const { data, error } = await supabase.rpc('unread_message_counts');
  if (error) return fetchUnreadMessageCounts(role);
  const counts = new Map<string, number>();
  for (const row of (data ?? []) as { appointment_id: string; unread: number }[]) {
    const n = Number(row.unread);
    if (n > 0) counts.set(row.appointment_id, n);
  }
  return counts;
}

/** Window event fired after messages were marked read, so badges elsewhere on the screen refresh. */
export const MESSAGES_READ_EVENT = 'rango:appointment-messages-read';

export function announceMessagesRead() {
  window.dispatchEvent(new Event(MESSAGES_READ_EVENT));
}

/**
 * Live unread counts: reloads on new messages (realtime INSERT; row level security limits the
 * events to the user's own conversations), when messages are read on this device, and every
 * 30 seconds as a fallback for dropped connections. Pass `enabled = false` to skip all work.
 */
export function useUnreadCounts(role: ChatRole, enabled = true): { counts: Map<string, number>; reload: () => void } {
  const { session } = useAuth();
  const userId = session?.user.id;
  const [counts, setCounts] = useState<Map<string, number>>(() => new Map());
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((n) => n + 1), []);

  useEffect(() => {
    if (!enabled || !userId) {
      setCounts(new Map());
      return;
    }
    let active = true;
    const load = () => {
      fetchUnreadCounts(role).then(
        (next) => active && setCounts(next),
        () => undefined,
      );
    };
    load();
    const timer = window.setInterval(load, 30000);
    window.addEventListener(MESSAGES_READ_EVENT, load);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener(MESSAGES_READ_EVENT, load);
    };
  }, [enabled, userId, role, tick]);

  useEffect(() => {
    if (!enabled || !userId) return;
    const channel = supabase
      .channel(`appointment-messages-unread:${role}:${userId}:${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'appointment_messages' }, () => setTick((n) => n + 1))
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [enabled, userId, role]);

  return { counts, reload };
}
