// Shared fixture rows, shaped like the real tables / RPC results (migrations 20261207100000-120000).
const IDS = {
  business: '11111111-1111-4111-8111-111111111111',
  owner: '22222222-2222-4222-8222-222222222222',
  customer: '33333333-3333-4333-8333-333333333333',
  catHair: '44444444-4444-4444-8444-444444444401',
  catNails: '44444444-4444-4444-8444-444444444402',
  svcHair: '55555555-5555-4555-8555-555555555501',
  svcNails: '55555555-5555-4555-8555-555555555502',
  employee: '66666666-6666-4666-8666-666666666601',
  campaign: '77777777-7777-4777-8777-777777777701',
  appt: '88888888-8888-4888-8888-888888888801',
  platformCategory: '99999999-9999-4999-8999-999999999901',
};

const BUSINESS_PHONE = '05321234567';

function business(overrides = {}) {
  return {
    id: IDS.business,
    owner_id: IDS.owner,
    category_id: IDS.platformCategory,
    extra_category_ids: [],
    name: 'Işıltı Güzellik Salonu',
    slug: 'isilti-guzellik',
    description: 'Test salonu.',
    address: 'Bağdat Cad. No:1',
    district: 'Kadıköy',
    city: 'İstanbul',
    latitude: null,
    longitude: null,
    logo_url: null,
    cover_url: null,
    gallery: [],
    gender_focus: 'unisex',
    deposit_type: 'percentage',
    deposit_value: 20,
    cancellation_hours: 24,
    auto_confirm: true,
    status: 'approved',
    is_verified: true,
    is_featured: false,
    rating_avg: 4.8,
    review_count: 0,
    booking_count: 3,
    min_price: 400,
    created_at: '2026-01-01T00:00:00Z',
    categories: { name: 'Güzellik Salonu', slug: 'guzellik-salonu', icon: 'sparkles' },
    // Not selected by PUBLIC_BUSINESS_COLUMNS, but a careless mock/server could leak it: keep it here to catch leaks.
    phone: BUSINESS_PHONE,
    email: 'salon@example.com',
    ...overrides,
  };
}

function service(id, name, price, categoryId, sort = 0, extra = {}) {
  return { id, business_id: IDS.business, name, description: '', price, duration_minutes: 60, is_active: true, sort_order: sort, category_id: categoryId, created_at: '2026-01-01T00:00:00Z', ...extra };
}

function category(id, name, sort) {
  return { id, business_id: IDS.business, name, sort_order: sort, created_at: '2026-01-01T00:00:00Z' };
}

function hours() {
  return [1, 2, 3, 4, 5, 6, 7].map((wd) => ({ id: `h${wd}`, business_id: IDS.business, weekday: wd, is_closed: false, open_time: '09:00:00', close_time: '21:00:00', break_start: null, break_end: null }));
}

function employee(serviceIds) {
  return { id: IDS.employee, business_id: IDS.business, full_name: 'Ayşe Yılmaz', title: 'Kuaför', bio: '', avatar_url: null, is_active: true, sort_order: 0, employee_services: serviceIds.map((service_id) => ({ service_id })) };
}

/** Row of business_service_prices (RETURNS TABLE in 20261207110000_campaigns.sql). */
function priceRow(svc, campaign) {
  if (!campaign) return { service_id: svc.id, list_price: svc.price, discount_amount: 0, final_price: svc.price, campaign_id: null, campaign_name: null, campaign_ends_at: null, discount_type: null, discount_value: null, funded_by: null };
  const discount = campaign.type === 'percentage' ? Math.round(svc.price * campaign.value) / 100 : Math.min(svc.price, campaign.value);
  return { service_id: svc.id, list_price: svc.price, discount_amount: discount, final_price: svc.price - discount, campaign_id: IDS.campaign, campaign_name: campaign.name, campaign_ends_at: '2026-12-31T21:00:00+00:00', discount_type: campaign.type, discount_value: campaign.value, funded_by: 'business' };
}

function profile(id, role, extra = {}) {
  return { id, role, full_name: role === 'customer' ? 'Ayşe Müşteri' : 'Selin Sahip', email: `${role}@example.com`, phone: '05559876543', gender: 'unspecified', city: 'İstanbul', district: 'Kadıköy', latitude: null, longitude: null, avatar_url: null, locale: 'tr', is_suspended: false, onboarding_done: true, created_at: '2026-01-01T00:00:00Z', ...extra };
}

function platformSettings(extra = {}) {
  return { id: 1, commission_rate: 10, payment_mode: 'live', payment_provider: 'paytr', paytr_test_mode: true, pending_payment_minutes: 15, slot_interval_minutes: 15, min_lead_minutes: 60, max_booking_days: 30, max_reschedules: 2, ...extra };
}

function bookingSettings(ps) {
  const { payment_mode, payment_provider, max_booking_days, min_lead_minutes, slot_interval_minutes, pending_payment_minutes } = ps;
  return { payment_mode, payment_provider, max_booking_days, min_lead_minutes, slot_interval_minutes, pending_payment_minutes };
}

function dayAfterTomorrow(hour) {
  const d = new Date(Date.now() + 2 * 86400000);
  const key = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  return `${key}T${String(hour).padStart(2, '0')}:00:00+03:00`;
}

module.exports = { IDS, BUSINESS_PHONE, business, service, category, hours, employee, priceRow, profile, platformSettings, bookingSettings, dayAfterTomorrow };
