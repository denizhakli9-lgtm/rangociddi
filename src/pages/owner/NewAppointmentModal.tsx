import type { Appointment } from '@/lib/types';

/** Prefill for "+ Randevu" (from a calendar slot, a customer card or "Saati değiştir"). Times are Istanbul 'HH:mm'. */
export interface NewAppointmentPrefill {
  customerId?: string;
  employeeId?: string;
  serviceId?: string;
  date?: string;
  time?: string;
}

export interface NewAppointmentModalProps {
  open: boolean;
  onClose: () => void;
  /** Called with the appointment id after a successful save (create or reschedule). */
  onSaved: (appointmentId: string) => void;
  prefill?: NewAppointmentPrefill;
  /** Move this business-entered appointment instead of creating a new one (service and customer stay). */
  reschedule?: Appointment | null;
}

// STUB — replaced by the full implementation (see scratchpad/design.md §3.3).
export function NewAppointmentModal(_props: NewAppointmentModalProps) {
  return null;
}
