import type { AppointmentSource, CollectionStatus, DepositState, ExpenseCategory, LedgerStatus, PaymentMethod } from '@/lib/types';

// ---------------------------------------------------------------------------------------------
// Labels. One string per state: "Ödeme bekliyor" only ever means "the customer still owes the
// business"; money Rango has not transferred yet is always worded as a Rango transfer.

export const SOURCE_LABEL: Record<AppointmentSource, string> = {
  rango: 'Rango',
  business: 'İşletme',
  unknown: 'Kaynak belirtilmemiş',
};

export const METHOD_LABEL: Record<PaymentMethod, string> = {
  cash: 'Nakit',
  card: 'Kart (POS)',
  bank_transfer: 'Havale/EFT',
  other: 'Diğer',
};

export const METHOD_OPTIONS: PaymentMethod[] = ['cash', 'card', 'bank_transfer', 'other'];

export const CATEGORY_LABEL: Record<ExpenseCategory, string> = {
  rent: 'Kira',
  salary: 'Maaş',
  supplies: 'Malzeme',
  other: 'Diğer',
};

export const CATEGORY_OPTIONS: ExpenseCategory[] = ['rent', 'salary', 'supplies', 'other'];

export const COLLECTION_LABEL: Record<CollectionStatus, string> = {
  paid: 'Tahsil edildi',
  partly_paid: 'Kısmen tahsil edildi',
  awaiting: 'Ödeme bekliyor',
  covered_online: 'Kapora online ödendi',
  refund_open: 'İptal · iade kaydedilmedi',
  retained: 'İptal · ücret işletmede',
  refunded: 'İade edildi',
  partly_refunded: 'Kısmi iade',
  not_tracked: 'Kayıt yok',
  not_due: '—',
};

export const DEPOSIT_LABEL: Record<DepositState, string> = {
  none: 'Kapora yok',
  test: 'Test kapora, tahsil edilmedi',
  pending: 'Kapora ödemesi bekleniyor',
  refund_pending: 'Kapora iadesi sürüyor',
  refunded: 'Kapora iade edildi',
  transferred: 'Rango aktardı',
  eligible: "Rango'dan aktarım bekleniyor",
  after_appointment: 'Randevu sonrası aktarılacak',
  needs_review: 'Rango inceliyor',
  legacy: 'Rango ile mutabakat bekleniyor',
};

export const TXN_STATUS_LABEL: Record<LedgerStatus, string> = {
  collected: 'Tahsil edildi',
  refunded: 'İade edildi',
  paid_expense: 'Ödendi',
  transferred: 'Rango aktardı',
  deducted: 'Rango kesintisi',
  voided: 'Silindi',
  awaiting_payment: 'Ödeme bekliyor',
  refund_open: 'İade kaydedilmedi',
  pending_transfer: "Rango'dan aktarım bekleniyor",
  after_appointment: 'Randevu sonrası aktarılacak',
  refund_pending: 'Kapora iadesi sürüyor',
  partly_paid: 'Kısmen ödendi · kalan bekleniyor',
  needs_review: 'Rango inceliyor',
  legacy_deposit: 'Rango ile mutabakat bekleniyor',
};

/** Hint shown under every free-text note field (KVKK: no special-category data such as health details). */
export const NOTE_PRIVACY_HINT = 'Sağlık bilgisi gibi özel nitelikli veriler yazmayın.';
