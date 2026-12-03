import type { ChannelGroup } from '../config/channels';
import type { ISODate } from '../lib/dates';

export type Severity = 'error' | 'warn' | 'info';

export interface Flag {
  code:
    | 'unreadable_mechanic'
    | 'ambiguous_number'
    | 'missing_dates'
    | 'end_before_start'
    | 'text_date'
    | 'spans_months'
    | 'outside_month'
    | 'unknown_channel'
    | 'single_branch'
    | 'duplicate_row'
    | 'tier'
    | 'incentive'
    | 'missing_description';
  severity: Severity;
  message: string;
}

export type MechanicType =
  | 'percent'
  | 'bundle_pct'
  | 'bxgy'
  | 'fixed_egp'
  | 'free_gift'
  | 'tiered'
  | 'text'
  | 'unparsed';

export interface Mechanic {
  type: MechanicType;
  /** Canonical form used for comparison, e.g. PCT:25, BUNDLE:1:50, BXGY:2:1. */
  canon: string;
  /** Human label, e.g. "25% off", "Buy 1, 2nd at 50% off". */
  label: string;
  raw: string;
  discountPct: number | null;
  buyQty: number | null;
  getQty: number | null;
  getPct: number | null;
  fixedAmount: number | null;
  mixMatch: boolean;
}

export interface ChannelInfo {
  raw: string;
  code: string;
  label: string;
  group: ChannelGroup;
  needsShopify: boolean;
  known: boolean;
}

export interface FundingPart {
  party: string;
  pct: number;
}

/** One offer row as parsed from a promo sheet. */
export interface ParsedOffer {
  rowNo: number;
  sheetName: string;
  raw: Record<'description' | 'promotion' | 'branch' | 'from' | 'to' | 'terms' | 'notes', string>;
  description: string;
  brand: string;
  brandKey: string;
  scope: string;
  scopeKey: string;
  identityKey: string;
  isIncentive: boolean;
  mechanic: Mechanic;
  channel: ChannelInfo;
  startDate: ISODate | null;
  endDate: ISODate | null;
  terms: string;
  termsKey: string;
  notes: string;
  notesKey: string;
  funding: FundingPart[];
  flags: Flag[];
  criticalHash: string;
  fullHash: string;
}

export interface ParseResult {
  fileName: string;
  sheetName: string;
  headerRow: number;
  title: string | null;
  offers: ParsedOffer[];
  duplicatesRemoved: number;
  detectedMonth: string | null;
  detectedLabel: string | null;
  fileModified: ISODate | null;
  warnings: string[];
}

/**
 * The subset of an offer revision needed for diffing. Built from a ParsedOffer
 * (new upload) or from a stored offer_revisions row (database).
 */
export interface ComparableRevision {
  identityKey: string;
  brandKey: string;
  scopeKey: string;
  description: string;
  channelCode: string;
  channelLabel: string;
  mechanicCanon: string;
  mechanicLabel: string;
  startDate: ISODate | null;
  endDate: ISODate | null;
  terms: string;
  termsKey: string;
  notes: string;
  notesKey: string;
}

export interface FieldChange {
  field: 'mechanic' | 'start_date' | 'end_date' | 'channel' | 'scope' | 'description' | 'terms' | 'notes';
  label: string;
  old: string;
  new: string;
  critical: boolean;
}

export type ChangeType = 'added' | 'modified' | 'unchanged' | 'reinstated' | 'cancelled' | 'expired_dropped';
