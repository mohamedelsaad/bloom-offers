import type { ChannelGroup } from '../config/channels';
import { ENDING_SOON_DAYS } from '../config/app';
import type { OfferRow } from '../data/types';
import { addDays, todayISO } from './dates';

export type QuickFilter = 'all' | 'active_today' | 'starting_tomorrow' | 'ending_soon' | 'needs_action' | 'needs_update' | 'custom';
export type StatusFilter = 'all' | 'done' | 'pending' | 'needs_update' | 'cancelled' | 'expired' | 'flagged';

export interface OfferFilters {
  search: string;
  channel: 'all' | ChannelGroup;
  shopifyOnly: boolean;
  quick: QuickFilter;
  status: StatusFilter;
  from: string;
  to: string;
  showRemoved: boolean;
}

export const DEFAULT_FILTERS: OfferFilters = {
  search: '',
  channel: 'all',
  shopifyOnly: false,
  quick: 'all',
  status: 'all',
  from: '',
  to: '',
  showRemoved: false,
};

export function isActiveOn(o: OfferRow, day: string): boolean {
  return Boolean(o.start_date && o.end_date && o.start_date <= day && o.end_date >= day);
}

/** Offer still needs someone to do something on Shopify. */
export function needsShopifyAction(o: OfferRow): boolean {
  if (!o.needs_shopify) return false;
  if (o.needs_update) return true;
  if (o.status !== 'active') return false;
  const today = todayISO();
  return !o.is_done && (!o.end_date || o.end_date >= today);
}

export function hasProblems(o: OfferRow): boolean {
  return o.flags?.some((f) => f.severity !== 'info') ?? false;
}

export function applyFilters(rows: OfferRow[], f: OfferFilters): OfferRow[] {
  const today = todayISO();
  const tomorrow = addDays(today, 1);
  const soon = addDays(today, ENDING_SOON_DAYS - 1);
  const q = f.search.trim().toLowerCase();
  return rows.filter((o) => {
    if (!f.showRemoved && o.status !== 'active' && !o.needs_update && f.status !== 'cancelled' && f.status !== 'expired') return false;
    if (f.channel !== 'all' && o.channel_group !== f.channel) return false;
    if (f.shopifyOnly && !o.needs_shopify) return false;
    if (q && !`${o.description} ${o.mechanic_label} ${o.channel_label} ${o.notes}`.toLowerCase().includes(q)) return false;
    switch (f.quick) {
      case 'active_today':
        if (!isActiveOn(o, today) || o.status !== 'active') return false;
        break;
      case 'starting_tomorrow':
        if (o.start_date !== tomorrow || o.status !== 'active') return false;
        break;
      case 'ending_soon':
        if (!o.end_date || o.end_date < today || o.end_date > soon || o.status !== 'active') return false;
        break;
      case 'needs_action':
        if (!needsShopifyAction(o)) return false;
        break;
      case 'needs_update':
        if (!o.needs_update) return false;
        break;
      case 'custom':
        if (f.from && (!o.end_date || o.end_date < f.from)) return false;
        if (f.to && (!o.start_date || o.start_date > f.to)) return false;
        break;
    }
    switch (f.status) {
      case 'done':
        return o.is_done && !o.needs_update;
      case 'pending':
        return o.status === 'active' && !o.is_done;
      case 'needs_update':
        return o.needs_update;
      case 'cancelled':
        return o.status === 'cancelled';
      case 'expired':
        return o.status === 'expired_dropped';
      case 'flagged':
        return hasProblems(o);
    }
    return true;
  });
}

export interface MonthStats {
  total: number;
  shopify: number;
  done: number;
  pending: number;
  needsUpdate: number;
  cancelled: number;
  expired: number;
  inStoreOnly: number;
}

/** Report numbers. Shopify counts include only offers that need Shopify work. */
export function monthStats(rows: OfferRow[]): MonthStats {
  const live = rows.filter((o) => o.status === 'active');
  const shop = live.filter((o) => o.needs_shopify);
  return {
    total: live.length,
    shopify: shop.length,
    done: shop.filter((o) => o.is_done && !o.needs_update).length,
    pending: shop.filter((o) => !o.is_done).length,
    needsUpdate: rows.filter((o) => o.needs_update).length,
    cancelled: rows.filter((o) => o.status === 'cancelled').length,
    expired: rows.filter((o) => o.status === 'expired_dropped').length,
    inStoreOnly: live.filter((o) => !o.needs_shopify).length,
  };
}
