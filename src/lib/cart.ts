import type { Employee, Service, ServicePrice } from './types';
import { toKurus } from './format';

/** Most services one booking can hold (the server refuses more: create_cart_appointment). */
export const CART_MAX = 6;

/** The cart as it travels in the booking link: `?hizmet=<id>,<id>` (one id is the old single-service link). */
export function parseCart(param: string | null): string[] {
  return [...new Set((param ?? '').split(',').map((id) => id.trim()).filter(Boolean))].slice(0, CART_MAX);
}

export const cartParam = (ids: string[]): string => ids.join(',');

/** What the customer sees and approves for a service: the server's campaign price, or the list price if none. */
export function priceOf(service: Service, prices: Map<string, ServicePrice>) {
  const p = prices.get(service.id);
  const list = p ? p.list_price : Number(service.price);
  const final = p ? p.final_price : Number(service.price);
  const discount = p ? p.discount_amount : 0;
  return { list, final, discount, campaignName: discount > 0 ? p?.campaign_name ?? null : null };
}

/**
 * Totals of the chosen services, the way the server adds them up: every service keeps its own campaign,
 * durations and prices are summed, and the booking shows the campaign of the largest discount.
 */
export function cartTotals(services: Service[], prices: Map<string, ServicePrice>) {
  let list = 0;
  let final = 0;
  let duration = 0;
  let best = 0;
  let campaignName: string | null = null;
  for (const s of services) {
    const p = priceOf(s, prices);
    list += toKurus(p.list);
    final += toKurus(p.final);
    duration += s.duration_minutes;
    if (p.campaignName && p.discount > best) {
      best = p.discount;
      campaignName = p.campaignName;
    }
  }
  return { count: services.length, list: list / 100, final: final / 100, discount: (list - final) / 100, duration, campaignName };
}

/** Specialists who offer every one of the services: a cart is done back to back by one specialist. */
export function commonStaff(employees: Employee[], serviceIds: string[]): Employee[] {
  if (!serviceIds.length) return [];
  return employees.filter((e) => serviceIds.every((id) => e.employee_services?.some((es) => es.service_id === id)));
}

/** A cheaper package for what is in the cart ("Saç Kesimi + Sakal Kesimi ₺900 → Saç ve Sakal Tıraşı ₺700"). */
export interface PackageOffer {
  pkg: Service;
  /** The services the package includes, in the package's order. */
  items: Service[];
  /** What leaves the cart (never the package itself): the services it replaces, or duplicates of what it already includes. */
  removes: Service[];
  /** The cart after accepting, in the same order: the package takes the place of the first service it replaces. */
  nextIds: string[];
  /** True when the package is already in the cart and one of its services was added too. */
  inCart: boolean;
  /** Campaign prices: of the replaced services (with the package itself when inCart), of the package, and the difference. */
  before: number;
  after: number;
  save: number;
  durationBefore: number;
  durationAfter: number;
}

const itemsOf = (s: Service): string[] => s.package_items ?? [];
/** The plain services a cart line stands for: a package's items, or the service itself. */
const unitsOf = (s: Service): string[] => (itemsOf(s).length ? itemsOf(s) : [s.id]);

/**
 * The best package offer for a cart of 2+ services, or null. A package (a service with 2+ package_items)
 * is offered when the cart holds every one of its services (directly or through a smaller package),
 * each of them is an active service of the page that is not a package itself, one specialist can do the
 * package with the rest of the cart, and it costs less than what it replaces at today's campaign prices.
 * The largest saving wins, then the package replacing more services. Money is added up in kuruş.
 */
export function packageOffer(
  cartIds: string[],
  services: Service[],
  prices: Map<string, ServicePrice>,
  employees: Employee[],
  dismissed: ReadonlySet<string> = new Set(),
): PackageOffer | null {
  if (cartIds.length < 2) return null;
  const byId = new Map(services.filter((s) => s.is_active !== false).map((s) => [s.id, s]));
  const cart = cartIds.flatMap((id) => byId.get(id) ?? []);
  let best: PackageOffer | null = null;
  let bestSave = 0;
  let bestCount = 0;
  for (const pkg of byId.values()) {
    const ids = itemsOf(pkg);
    if (ids.length < 2 || dismissed.has(pkg.id)) continue;
    const items = ids.flatMap((id) => byId.get(id) ?? []);
    // An item that is missing, inactive or a package itself: the package is never offered.
    if (items.length !== ids.length || items.some((s) => itemsOf(s).length)) continue;
    const inPkg = new Set(ids);
    const replaced = cart.filter((c) => unitsOf(c).every((u) => inPkg.has(u)));
    // The cart lacks something the package has, or there is nothing to merge.
    if (replaced.length < 2 || new Set(replaced.flatMap(unitsOf)).size !== inPkg.size) continue;
    const first = cartIds.indexOf(replaced[0].id);
    const rest = cartIds.filter((id) => !replaced.some((r) => r.id === id));
    const nextIds = [...rest.slice(0, first), pkg.id, ...rest.slice(first)];
    // Nobody does the package together with the rest of the cart: the specialist step would refuse it.
    if (!commonStaff(employees, nextIds).length) continue;
    const beforeK = replaced.reduce((t, r) => t + toKurus(priceOf(r, prices).final), 0);
    const afterK = toKurus(priceOf(pkg, prices).final);
    const saveK = beforeK - afterK;
    if (saveK <= 0) continue;
    if (best && (saveK < bestSave || (saveK === bestSave && replaced.length <= bestCount))) continue;
    bestSave = saveK;
    bestCount = replaced.length;
    best = {
      pkg,
      items,
      removes: replaced.filter((r) => r.id !== pkg.id),
      nextIds,
      inCart: cartIds.includes(pkg.id),
      before: beforeK / 100,
      after: afterK / 100,
      save: saveK / 100,
      durationBefore: replaced.reduce((t, r) => t + r.duration_minutes, 0),
      durationAfter: pkg.duration_minutes,
    };
  }
  return best;
}

/**
 * Why a service cannot join the cart, or null when it can. Only checked against a cart that already has
 * something in it; a first service is always selectable, as it was before carts.
 */
export function cartBlock(serviceId: string, cart: string[], employees: Employee[]): 'full' | 'staff' | null {
  if (!cart.length || cart.includes(serviceId)) return null;
  if (cart.length >= CART_MAX) return 'full';
  return commonStaff(employees, [...cart, serviceId]).length ? null : 'staff';
}
