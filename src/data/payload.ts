import { toComparable } from '../domain/parser';
import type { DiffResult } from '../domain/diff';
import type { ComparableRevision, ParseResult, ParsedOffer } from '../domain/types';
import type { RevisionRow } from './types';

/** offer_revisions columns for one parsed row. */
export function revisionColumns(o: ParsedOffer) {
  return {
    row_no: o.rowNo,
    sheet_name: o.sheetName,
    raw: o.raw,
    description: o.description,
    brand: o.brand,
    brand_key: o.brandKey,
    scope: o.scope,
    scope_key: o.scopeKey,
    identity_key: o.identityKey,
    is_incentive: o.isIncentive,
    mechanic_raw: o.mechanic.raw,
    mechanic_type: o.mechanic.type,
    mechanic_canon: o.mechanic.canon,
    mechanic_label: o.mechanic.label,
    discount_pct: o.mechanic.discountPct,
    buy_qty: o.mechanic.buyQty,
    get_qty: o.mechanic.getQty,
    get_pct: o.mechanic.getPct,
    fixed_amount: o.mechanic.fixedAmount,
    mix_match: o.mechanic.mixMatch,
    channel_raw: o.channel.raw,
    channel_code: o.channel.code,
    channel_label: o.channel.label,
    channel_group: o.channel.group,
    needs_shopify: o.channel.needsShopify,
    start_date: o.startDate,
    end_date: o.endDate,
    terms: o.terms,
    terms_key: o.termsKey,
    notes: o.notes,
    notes_key: o.notesKey,
    funding: o.funding,
    flags: o.flags,
    critical_hash: o.criticalHash,
    full_hash: o.fullHash,
  };
}

export interface IngestMeta {
  campaignMonth: string; // YYYY-MM
  campaignTitle: string | null;
  label: string;
  fileName: string;
  fileSha256: string;
  storagePath: string | null;
  issuedOn: string;
  baseVersionId: string | null;
}

export function buildIngestPayload(meta: IngestMeta, parsed: ParseResult, diff: DiffResult) {
  const flagCount = parsed.offers.reduce((n, o) => n + o.flags.filter((f) => f.severity !== 'info').length, 0);
  return {
    campaign_month: `${meta.campaignMonth}-01`,
    campaign_title: meta.campaignTitle,
    label: meta.label,
    file_name: meta.fileName,
    file_sha256: meta.fileSha256,
    storage_path: meta.storagePath,
    issued_on: meta.issuedOn,
    base_version_id: meta.baseVersionId,
    parse_report: {
      sheet: parsed.sheetName,
      header_row: parsed.headerRow,
      title: parsed.title,
      rows: parsed.offers.length,
      duplicates_removed: parsed.duplicatesRemoved,
      flagged_rows: flagCount,
      warnings: parsed.warnings,
      counts: diff.counts,
    },
    rows: diff.matches.map((m) => ({
      offer_id: m.offerId,
      change_type: m.changeType,
      field_changes: m.fieldChanges,
      critical: m.critical,
      match_method: m.matchMethod,
      match_score: m.matchScore,
      revision: revisionColumns(parsed.offers[m.newIndex]),
    })),
    removed: diff.removed.map((r) => ({ offer_id: r.offerId, change_type: r.changeType })),
  };
}

/** Stored revision -> comparable shape used by the diff engine. */
export function revisionToComparable(r: Pick<RevisionRow,
  'identity_key' | 'brand_key' | 'scope_key' | 'description' | 'channel_code' | 'channel_label' | 'mechanic_canon' |
  'mechanic_label' | 'start_date' | 'end_date' | 'terms' | 'terms_key' | 'notes' | 'notes_key'>): ComparableRevision {
  return {
    identityKey: r.identity_key,
    brandKey: r.brand_key,
    scopeKey: r.scope_key,
    description: r.description,
    channelCode: r.channel_code,
    channelLabel: r.channel_label,
    mechanicCanon: r.mechanic_canon,
    mechanicLabel: r.mechanic_label,
    startDate: r.start_date,
    endDate: r.end_date,
    terms: r.terms,
    termsKey: r.terms_key,
    notes: r.notes,
    notesKey: r.notes_key,
  };
}

export { toComparable };
