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

/**
 * Why a service cannot join the cart, or null when it can. Only checked against a cart that already has
 * something in it; a first service is always selectable, as it was before carts.
 */
export function cartBlock(serviceId: string, cart: string[], employees: Employee[]): 'full' | 'staff' | null {
  if (!cart.length || cart.includes(serviceId)) return null;
  if (cart.length >= CART_MAX) return 'full';
  return commonStaff(employees, [...cart, serviceId]).length ? null : 'staff';
}
