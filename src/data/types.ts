import type { ChannelGroup } from '../config/channels';
import type { ChangeType, FieldChange, Flag, FundingPart } from '../domain/types';
import type { ReminderTrigger } from '../domain/reminders';
import type { SkuListKind } from '../domain/sku';

export interface Campaign {
  id: string;
  month: string; // YYYY-MM-01
  title: string | null;
  created_at: string;
}

export interface SheetVersion {
  id: string;
  campaign_id: string;
  seq: number;
  label: string;
  file_name: string;
  file_sha256: string;
  storage_path: string | null;
  issued_on: string;
  base_version_id: string | null;
  parse_report: Record<string, unknown>;
  uploaded_at: string;
}

/** Row of the offer_overview view. */
export interface OfferRow {
  offer_id: string;
  campaign_id: string;
  campaign_month: string;
  identity_key: string;
  status: 'active' | 'cancelled' | 'expired_dropped';
  first_version_id: string;
  last_version_id: string;
  status_changed_version_id: string | null;
  revision_id: string;
  revision_version_id: string;
  row_no: number;
  description: string;
  brand: string;
  brand_key: string;
  scope: string;
  scope_key: string;
  is_incentive: boolean;
  mechanic_raw: string;
  mechanic_type: string;
  mechanic_canon: string;
  mechanic_label: string;
  discount_pct: number | null;
  channel_raw: string;
  channel_code: string;
  channel_label: string;
  channel_group: ChannelGroup;
  needs_shopify: boolean;
  start_date: string | null;
  end_date: string | null;
  terms: string;
  terms_key: string;
  notes: string;
  notes_key: string;
  funding: FundingPart[];
  flags: Flag[];
  critical_hash: string;
  is_done: boolean;
  done_at: string | null;
  done_revision_id: string | null;
  shopify_note: string | null;
  done_critical_hash: string | null;
  needs_update: boolean;
  excluded_lists: number;
  included_lists: number;
  excluded_sku_count: number;
  included_sku_count: number;
  active_reminders: number;
  last_change: ChangeType | null;
  last_field_changes: FieldChange[] | null;
  revision_count: number;
}

export interface RevisionRow {
  id: string;
  offer_id: string;
  version_id: string;
  row_no: number;
  description: string;
  brand: string;
  brand_key: string;
  scope: string;
  scope_key: string;
  identity_key: string;
  mechanic_raw: string;
  mechanic_canon: string;
  mechanic_label: string;
  channel_code: string;
  channel_label: string;
  channel_group: ChannelGroup;
  needs_shopify: boolean;
  start_date: string | null;
  end_date: string | null;
  terms: string;
  terms_key: string;
  notes: string;
  notes_key: string;
  flags: Flag[];
  critical_hash: string;
  created_at: string;
}

export interface DiffItemRow {
  id: string;
  version_id: string;
  offer_id: string;
  change_type: ChangeType;
  field_changes: FieldChange[];
  critical: boolean;
  match_method: string | null;
}

export interface ExecutionEvent {
  id: number;
  offer_id: string;
  event: string;
  payload: Record<string, unknown>;
  at: string;
}

export interface SkuList {
  id: string;
  campaign_id: string | null;
  name: string;
  kind: SkuListKind;
  created_at: string;
}

export interface SkuListVersion {
  id: string;
  sku_list_id: string;
  seq: number;
  source: 'xlsx' | 'paste' | 'shopify_csv';
  file_name: string | null;
  item_count: number;
  created_at: string;
}

export interface Reminder {
  id: string;
  offer_id: string;
  trigger: ReminderTrigger;
  offset_days: number;
  enabled: boolean;
  extra_recipients: string[];
  last_sent_for: string | null;
  last_sent_at: string | null;
}

export interface ReminderSettings {
  recipients: string[];
  app_url: string;
}
