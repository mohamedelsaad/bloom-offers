import { supabase } from '../lib/supabase';
import { STORAGE_BUCKET } from '../config/app';
import type { BaseOffer, VersionRow } from '../domain/diff';
import type { SkuItem, SkuListKind } from '../domain/sku';
import type { ReminderTrigger } from '../domain/reminders';
import { revisionToComparable } from './payload';
import type {
  Campaign, DiffItemRow, ExecutionEvent, OfferRow, Reminder, ReminderSettings, RevisionRow, SheetVersion, SkuList, SkuListVersion,
} from './types';

function check<T>(res: { data: T | null; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data as T;
}

const PAGE = 1000;

/** Fetch every row of a query, 1000 at a time (PostgREST caps responses). */
async function fetchAll<T>(build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const rows = check(await build(from, from + PAGE - 1));
    out.push(...rows);
    if (rows.length < PAGE) break;
  }
  return out;
}

// ---------------------------------------------------------------- campaigns
export async function listCampaigns(): Promise<Campaign[]> {
  return check(await supabase.from('campaigns').select('*').order('month', { ascending: false }));
}

export async function listVersions(campaignId: string): Promise<SheetVersion[]> {
  return check(await supabase.from('sheet_versions').select('*').eq('campaign_id', campaignId).order('seq', { ascending: true }));
}

export async function listAllVersions(): Promise<SheetVersion[]> {
  return check(await supabase.from('sheet_versions').select('*').order('uploaded_at', { ascending: true }));
}

export async function getCampaignByMonth(month: string): Promise<Campaign | null> {
  return check(await supabase.from('campaigns').select('*').eq('month', `${month}-01`).maybeSingle());
}

// ---------------------------------------------------------------- offers
export async function listOffers(campaignId: string): Promise<OfferRow[]> {
  return fetchAll<OfferRow>((a, b) =>
    supabase.from('offer_overview').select('*').eq('campaign_id', campaignId).order('brand_key').order('start_date').range(a, b),
  );
}

/** Offers (any month) whose current dates overlap [start, end]. Used by the calendar. */
export async function listOffersInRange(start: string, end: string): Promise<OfferRow[]> {
  return fetchAll<OfferRow>((a, b) =>
    supabase.from('offer_overview').select('*').lte('start_date', end).gte('end_date', start).order('start_date').range(a, b),
  );
}

export async function listOffersNeedingUpdate(): Promise<OfferRow[]> {
  return check(await supabase.from('offer_overview').select('*').eq('needs_update', true).order('start_date'));
}

export async function getOffer(offerId: string): Promise<OfferRow | null> {
  return check(await supabase.from('offer_overview').select('*').eq('offer_id', offerId).maybeSingle());
}

export async function listRevisions(offerId: string): Promise<RevisionRow[]> {
  return check(await supabase.from('offer_revisions').select('*').eq('offer_id', offerId).order('created_at'));
}

export async function getRevision(id: string): Promise<RevisionRow | null> {
  return check(await supabase.from('offer_revisions').select('*').eq('id', id).maybeSingle());
}

export async function listOfferDiffItems(offerId: string): Promise<DiffItemRow[]> {
  return check(await supabase.from('diff_items').select('*').eq('offer_id', offerId).order('created_at'));
}

export async function listEvents(offerId: string): Promise<ExecutionEvent[]> {
  return check(await supabase.from('execution_events').select('*').eq('offer_id', offerId).order('at', { ascending: false }).limit(50));
}

export async function setDone(offerId: string, done: boolean): Promise<void> {
  check(await supabase.rpc('set_offer_done', { p_offer: offerId, p_done: done }));
}

export async function confirmUpdated(offerId: string): Promise<void> {
  check(await supabase.rpc('confirm_offer_updated', { p_offer: offerId }));
}

export async function saveShopifyNote(offerId: string, note: string): Promise<void> {
  check(await supabase.from('shopify_execution').upsert({ offer_id: offerId, note, updated_at: new Date().toISOString() }, { onConflict: 'offer_id' }));
}

// ---------------------------------------------------------------- versions & diff
/** Current state of every offer in a campaign, as the base for diffing a new upload. */
export async function loadDiffBase(campaignId: string | null): Promise<{ base: BaseOffer[]; latest: SheetVersion | null }> {
  if (!campaignId) return { base: [], latest: null };
  const offers = await fetchAll<{ id: string; status: BaseOffer['status']; offer_revisions: RevisionRow }>((a, b) =>
    supabase
      .from('offers')
      .select('id, status, offer_revisions!offers_current_revision_fk(*)')
      .eq('campaign_id', campaignId)
      .range(a, b) as unknown as PromiseLike<{ data: { id: string; status: BaseOffer['status']; offer_revisions: RevisionRow }[] | null; error: { message: string } | null }>,
  );
  const versions = await listVersions(campaignId);
  return {
    base: offers.map((o) => ({ offerId: o.id, status: o.status, rev: revisionToComparable(o.offer_revisions) })),
    latest: versions.at(-1) ?? null,
  };
}

export async function loadVersionRows(versionId: string): Promise<(VersionRow & { raw: RevisionRow })[]> {
  const rows = await fetchAll<RevisionRow>((a, b) => supabase.from('offer_revisions').select('*').eq('version_id', versionId).order('row_no').range(a, b));
  return rows.map((r) => ({ offerId: r.offer_id, rev: revisionToComparable(r), raw: r }));
}

export async function listDiffItems(versionId: string): Promise<DiffItemRow[]> {
  return fetchAll<DiffItemRow>((a, b) => supabase.from('diff_items').select('*').eq('version_id', versionId).range(a, b));
}

export async function uploadOriginalFile(month: string, file: File, sha: string): Promise<string | null> {
  const path = `${month}/${sha.slice(0, 12)}-${file.name.replace(/[^\w.\- ]+/g, '_')}`;
  const { error } = await supabase.storage.from(STORAGE_BUCKET).upload(path, file, { upsert: false });
  if (error && !/exists/i.test(error.message)) {
    console.warn('Original file not stored:', error.message);
    return null;
  }
  return path;
}

export async function downloadOriginalFile(path: string): Promise<Blob> {
  const { data, error } = await supabase.storage.from(STORAGE_BUCKET).download(path);
  if (error) throw new Error(error.message);
  return data;
}

/** Remove original Excel files after a delete. A failure here never undoes the delete. */
async function removeStoredFiles(paths: string[] | null): Promise<void> {
  const list = (paths ?? []).filter(Boolean);
  if (!list.length) return;
  const { error } = await supabase.storage.from(STORAGE_BUCKET).remove(list);
  if (error) console.warn('Original file(s) not removed:', error.message);
}

/** Delete a whole month: versions, offers, revisions, diffs and Shopify ticks (SKU lists are kept). */
export async function deleteCampaign(campaignId: string): Promise<void> {
  const paths = check(await supabase.rpc('delete_campaign', { p_campaign: campaignId })) as unknown as string[] | null;
  await removeStoredFiles(paths);
}

/** Delete the newest version of a month; offers roll back to the previous version. */
export async function deleteLatestVersion(versionId: string): Promise<void> {
  const paths = check(await supabase.rpc('delete_latest_version', { p_version: versionId })) as unknown as string[] | null;
  await removeStoredFiles(paths);
}

export async function ingestVersion(payload: unknown): Promise<string> {
  return check(await supabase.rpc('ingest_version', { p: payload })) as unknown as string;
}

// ---------------------------------------------------------------- SKU lists
export async function listSkuLists(): Promise<(SkuList & { versions: SkuListVersion[]; links: { offer_id: string }[] })[]> {
  return check(
    await supabase
      .from('sku_lists')
      .select('*, versions:sku_list_versions(*), links:offer_sku_links(offer_id)')
      .order('created_at', { ascending: false }),
  );
}

export async function createSkuList(name: string, kind: SkuListKind, campaignId: string | null): Promise<SkuList> {
  return check(await supabase.from('sku_lists').insert({ name, kind, campaign_id: campaignId }).select().single());
}

export async function renameSkuList(id: string, name: string): Promise<void> {
  check(await supabase.from('sku_lists').update({ name }).eq('id', id));
}

export async function addSkuListVersion(listId: string, source: SkuListVersion['source'], fileName: string | null, items: SkuItem[]): Promise<string> {
  return check(await supabase.rpc('add_sku_list_version', { p_list: listId, p_source: source, p_file_name: fileName, p_items: items })) as unknown as string;
}

export async function loadSkuItems(versionId: string): Promise<SkuItem[]> {
  const rows = await fetchAll<{ bloom_code: string | null; barcode: string | null; sku_name: string; brand: string | null }>((a, b) =>
    supabase.from('sku_items').select('bloom_code, barcode, sku_name, brand').eq('list_version_id', versionId).order('id').range(a, b),
  );
  return rows.map((r) => ({ bloomCode: r.bloom_code, barcode: r.barcode, name: r.sku_name, brand: r.brand }));
}

export async function linkSkuList(offerIds: string[], listId: string): Promise<void> {
  check(await supabase.from('offer_sku_links').upsert(offerIds.map((offer_id) => ({ offer_id, sku_list_id: listId })), { onConflict: 'offer_id,sku_list_id' }));
}

export async function unlinkSkuList(offerId: string, listId: string): Promise<void> {
  check(await supabase.from('offer_sku_links').delete().eq('offer_id', offerId).eq('sku_list_id', listId));
}

export async function listOfferSkuLists(offerId: string): Promise<(SkuList & { versions: SkuListVersion[] })[]> {
  const rows = check(
    await supabase.from('offer_sku_links').select('sku_lists(*, versions:sku_list_versions(*))').eq('offer_id', offerId),
  ) as unknown as { sku_lists: SkuList & { versions: SkuListVersion[] } }[];
  return rows.map((r) => r.sku_lists).filter(Boolean);
}

export async function saveReconciliation(row: {
  sku_list_id: string; sku_list_version_id: string; offer_id: string | null; collection_count: number; result: unknown;
}): Promise<void> {
  check(await supabase.from('reconciliations').insert(row));
}

export async function listReconciliations(listId: string) {
  return check(
    await supabase.from('reconciliations').select('id, created_at, collection_count, result').eq('sku_list_id', listId)
      .order('created_at', { ascending: false }).limit(10),
  ) as { id: string; created_at: string; collection_count: number; result: { add: number; remove: number; unchanged: number } }[];
}

// ---------------------------------------------------------------- reminders
export async function listReminders(offerId: string): Promise<Reminder[]> {
  return check(await supabase.from('reminders').select('*').eq('offer_id', offerId).order('created_at'));
}

export async function upsertReminder(r: { offer_id: string; trigger: ReminderTrigger; offset_days: number; enabled: boolean; extra_recipients?: string[] }): Promise<void> {
  check(await supabase.from('reminders').upsert(
    { extra_recipients: [], ...r },
    { onConflict: 'offer_id,trigger,offset_days' },
  ));
}

export async function deleteReminder(id: string): Promise<void> {
  check(await supabase.from('reminders').delete().eq('id', id));
}

export async function getReminderSettings(): Promise<ReminderSettings> {
  const row = check(await supabase.from('app_settings').select('value').eq('key', 'reminders').maybeSingle()) as { value: ReminderSettings } | null;
  return { recipients: row?.value?.recipients ?? [], app_url: row?.value?.app_url ?? '' };
}

export async function saveReminderSettings(s: ReminderSettings): Promise<void> {
  check(await supabase.from('app_settings').upsert({ key: 'reminders', value: s, updated_at: new Date().toISOString() }));
}

export async function listReminderLog(limit = 20) {
  return check(await supabase.from('reminder_log').select('*').order('sent_at', { ascending: false }).limit(limit)) as {
    id: number; fire_date: string; recipients: string[]; status: string; error: string | null; sent_at: string; offer_id: string | null;
  }[];
}

export async function invokeReminderFunction(body: Record<string, unknown>): Promise<{ ok?: boolean; error?: string; sent?: number }> {
  const { data, error } = await supabase.functions.invoke('send-reminders', { body });
  if (error) {
    const ctx = (error as { context?: Response }).context;
    if (ctx && typeof ctx.json === 'function') {
      const j = await ctx.json().catch(() => null);
      if (j?.error) return { error: j.error };
    }
    return { error: error.message };
  }
  return data as { ok?: boolean; error?: string; sent?: number };
}
