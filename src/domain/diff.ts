import { RENAME_SIMILARITY, WAVE_MATCH_THRESHOLD } from '../config/app';
import { daysBetween, fmtDate, overlapDays, type ISODate } from '../lib/dates';
import { displayCase, similarity } from '../lib/text';
import { toComparable } from './parser';
import type { ChangeType, ComparableRevision, FieldChange, ParsedOffer } from './types';

export type OfferStatus = 'active' | 'cancelled' | 'expired_dropped';

export interface BaseOffer {
  offerId: string;
  status: OfferStatus;
  rev: ComparableRevision;
}

export interface MatchResult {
  newIndex: number;
  offerId: string | null;
  changeType: Extract<ChangeType, 'added' | 'modified' | 'unchanged' | 'reinstated'>;
  fieldChanges: FieldChange[];
  critical: boolean;
  matchMethod: 'exact' | 'wave' | 'single_in_group' | 'manual' | 'none';
  matchScore: number;
}

export interface RemovedResult {
  offerId: string;
  changeType: Extract<ChangeType, 'cancelled' | 'expired_dropped'>;
  rev: ComparableRevision;
}

export interface Suggestion {
  newIndex: number;
  offerId: string;
  kind: 'possible_rename' | 'channel_changed';
  score: number;
  oldDescription: string;
  oldChannel: string;
}

export interface DiffResult {
  matches: MatchResult[];
  removed: RemovedResult[];
  suggestions: Suggestion[];
  counts: Record<ChangeType, number>;
}

export interface DiffOptions {
  /** Date the new sheet was issued. Waves missing from the new sheet that ended before this date are "expired and dropped". */
  issuedOn: ISODate;
  /** Pairs confirmed by the user in the preview (new row index -> existing offer id). */
  forcedPairs?: Map<number, string>;
}

const FIELD_LABELS: Record<FieldChange['field'], string> = {
  mechanic: 'Mechanic / discount',
  start_date: 'Start date',
  end_date: 'End date',
  channel: 'Channel',
  scope: 'Scope / exclusions',
  description: 'Description',
  terms: 'Terms',
  notes: 'Notes / funding',
};

/** Field-by-field differences between two revisions of the same offer. */
export function compareRevisions(a: ComparableRevision, b: ComparableRevision): FieldChange[] {
  const out: FieldChange[] = [];
  const push = (field: FieldChange['field'], oldV: string, newV: string, critical: boolean) =>
    out.push({ field, label: FIELD_LABELS[field], old: oldV, new: newV, critical });
  const y = a.startDate ? +a.startDate.slice(0, 4) : undefined;

  if (a.mechanicCanon !== b.mechanicCanon) push('mechanic', a.mechanicLabel, b.mechanicLabel, true);
  if (a.startDate !== b.startDate) push('start_date', fmtDate(a.startDate, y), fmtDate(b.startDate, y), true);
  if (a.endDate !== b.endDate) push('end_date', fmtDate(a.endDate, y), fmtDate(b.endDate, y), true);
  if (a.channelCode !== b.channelCode) push('channel', a.channelLabel, b.channelLabel, true);
  if (a.scopeKey !== b.scopeKey) push('scope', a.scopeKey || '(none)', b.scopeKey || '(none)', true);
  else if (a.brandKey !== b.brandKey) push('description', a.description, b.description, false);
  if (a.termsKey !== b.termsKey) push('terms', a.terms || '—', b.terms || '—', false);
  if (a.notesKey !== b.notesKey) push('notes', a.notes || '—', b.notes || '—', false);
  return out;
}

function sameContent(a: ComparableRevision, b: ComparableRevision): boolean {
  return compareRevisions(a, b).length === 0;
}

/** How likely two waves inside the same brand + scope + channel group are the same offer (0-100). */
export function waveScore(a: ComparableRevision, b: ComparableRevision): number {
  if (sameContent(a, b)) return 100;
  const sameMech = a.mechanicCanon === b.mechanicCanon ? 20 : 0;
  if (!a.startDate || !a.endDate || !b.startDate || !b.endDate) return 40 + sameMech;
  if (a.startDate === b.startDate && a.endDate === b.endDate) return Math.min(99, 80 + sameMech);
  const ov = overlapDays(a.startDate, a.endDate, b.startDate, b.endDate);
  if (ov > 0) {
    const s = a.startDate < b.startDate ? a.startDate : b.startDate;
    const e = a.endDate > b.endDate ? a.endDate : b.endDate;
    const union = daysBetween(s, e) + 1;
    return Math.min(95, Math.round(40 + 30 * (ov / union) + sameMech));
  }
  return sameMech;
}

function classifyRemoved(rev: ComparableRevision, issuedOn: ISODate): RemovedResult['changeType'] {
  return rev.endDate && rev.endDate < issuedOn ? 'expired_dropped' : 'cancelled';
}

function emptyCounts(): Record<ChangeType, number> {
  return { added: 0, modified: 0, unchanged: 0, reinstated: 0, cancelled: 0, expired_dropped: 0 };
}

/**
 * Match every row of a new sheet version to an existing offer.
 *
 * 1. Rows the user confirmed in the preview are paired first.
 * 2. Rows are grouped by identity (brand + scope + channel). Inside a group,
 *    every old/new pair is scored by waveScore and the best pairs above the
 *    threshold are taken one-to-one (handles multi-wave brands and tiers).
 *    If exactly one old and one new wave are left in a group they are paired
 *    too (a wave whose dates moved completely).
 * 3. Leftovers produce suggestions (possible rename / channel changed) that the
 *    user can confirm; nothing fuzzy is merged automatically.
 * 4. Old active offers that were not matched are "cancelled", or
 *    "expired and dropped" when they had already ended before issuedOn.
 */
export function diffAgainstBase(base: BaseOffer[], next: ParsedOffer[], opts: DiffOptions): DiffResult {
  const newRevs = next.map(toComparable);
  const usable = base.filter((b) => b.status !== 'expired_dropped');
  const usedOld = new Set<string>();
  const matched = new Map<number, { offerId: string; score: number; method: MatchResult['matchMethod'] }>();
  const byId = new Map(usable.map((b) => [b.offerId, b]));

  opts.forcedPairs?.forEach((offerId, newIndex) => {
    if (byId.has(offerId) && !usedOld.has(offerId) && newIndex < next.length) {
      usedOld.add(offerId);
      matched.set(newIndex, { offerId, score: 0, method: 'manual' });
    }
  });

  const groupsOld = new Map<string, BaseOffer[]>();
  usable.forEach((b) => {
    if (usedOld.has(b.offerId)) return;
    groupsOld.set(b.rev.identityKey, [...(groupsOld.get(b.rev.identityKey) ?? []), b]);
  });
  const groupsNew = new Map<string, number[]>();
  newRevs.forEach((r, i) => {
    if (matched.has(i)) return;
    groupsNew.set(r.identityKey, [...(groupsNew.get(r.identityKey) ?? []), i]);
  });

  groupsNew.forEach((newIdx, key) => {
    const olds = groupsOld.get(key);
    if (!olds?.length) return;
    const pairs: { i: number; o: BaseOffer; s: number }[] = [];
    for (const i of newIdx) for (const o of olds) pairs.push({ i, o, s: waveScore(o.rev, newRevs[i]) });
    // Prefer active offers over cancelled ones on ties, then higher score.
    pairs.sort((a, b) => b.s - a.s || (a.o.status === 'active' ? -1 : 1));
    for (const p of pairs) {
      if (p.s < WAVE_MATCH_THRESHOLD) break;
      if (matched.has(p.i) || usedOld.has(p.o.offerId)) continue;
      matched.set(p.i, { offerId: p.o.offerId, score: p.s, method: p.s === 100 ? 'exact' : 'wave' });
      usedOld.add(p.o.offerId);
    }
    const leftNew = newIdx.filter((i) => !matched.has(i));
    const leftOld = olds.filter((o) => !usedOld.has(o.offerId) && o.status === 'active');
    if (leftNew.length === 1 && leftOld.length === 1) {
      const i = leftNew[0];
      const o = leftOld[0];
      // Only pair a moved wave when it was not simply replaced by a later one.
      const s = waveScore(o.rev, newRevs[i]);
      const oldStillRunning = !o.rev.endDate || o.rev.endDate >= opts.issuedOn;
      if (oldStillRunning) {
        matched.set(i, { offerId: o.offerId, score: Math.max(s, 50), method: 'single_in_group' });
        usedOld.add(o.offerId);
      }
    }
  });

  // Suggestions for leftovers.
  const suggestions: Suggestion[] = [];
  const takenSuggestion = new Set<string>();
  const unmatchedOld = usable.filter((b) => !usedOld.has(b.offerId) && b.status === 'active');
  newRevs.forEach((r, i) => {
    if (matched.has(i)) return;
    let best: Suggestion | null = null;
    for (const o of unmatchedOld) {
      if (takenSuggestion.has(o.offerId)) continue;
      if (o.rev.channelCode === r.channelCode) {
        const sim = similarity(`${o.rev.brandKey} ${o.rev.scopeKey}`, `${r.brandKey} ${r.scopeKey}`);
        if (sim >= RENAME_SIMILARITY && (!best || sim > best.score)) {
          best = { newIndex: i, offerId: o.offerId, kind: 'possible_rename', score: sim, oldDescription: o.rev.description, oldChannel: o.rev.channelLabel };
        }
      } else if (
        o.rev.brandKey === r.brandKey && o.rev.scopeKey === r.scopeKey &&
        o.rev.startDate === r.startDate && o.rev.endDate === r.endDate &&
        !newRevs.some((x, j) => j !== i && x.identityKey === o.rev.identityKey)
      ) {
        if (!best || best.score < 0.9) {
          best = { newIndex: i, offerId: o.offerId, kind: 'channel_changed', score: 0.9, oldDescription: o.rev.description, oldChannel: o.rev.channelLabel };
        }
      }
    }
    if (best) {
      takenSuggestion.add(best.offerId);
      suggestions.push(best);
    }
  });

  const counts = emptyCounts();
  const matches: MatchResult[] = newRevs.map((r, i) => {
    const m = matched.get(i);
    if (!m) {
      counts.added++;
      return { newIndex: i, offerId: null, changeType: 'added', fieldChanges: [], critical: false, matchMethod: 'none', matchScore: 0 };
    }
    const old = byId.get(m.offerId)!;
    const fieldChanges = compareRevisions(old.rev, r);
    const critical = fieldChanges.some((f) => f.critical);
    const changeType: MatchResult['changeType'] =
      old.status === 'cancelled' ? 'reinstated' : fieldChanges.length ? 'modified' : 'unchanged';
    counts[changeType]++;
    return { newIndex: i, offerId: m.offerId, changeType, fieldChanges, critical, matchMethod: m.method, matchScore: m.score };
  });

  const removed: RemovedResult[] = usable
    .filter((b) => b.status === 'active' && !usedOld.has(b.offerId))
    .map((b) => ({ offerId: b.offerId, changeType: classifyRemoved(b.rev, opts.issuedOn), rev: b.rev }));
  removed.forEach((r) => counts[r.changeType]++);

  return { matches, removed, suggestions, counts };
}

export interface VersionRow {
  offerId: string;
  rev: ComparableRevision;
}

export interface PairDiffRow {
  offerId: string;
  changeType: Extract<ChangeType, 'added' | 'modified' | 'unchanged' | 'cancelled' | 'expired_dropped'>;
  before: ComparableRevision | null;
  after: ComparableRevision | null;
  fieldChanges: FieldChange[];
  critical: boolean;
}

/** Compare any two stored versions (rows already carry offer ids). */
export function compareStoredVersions(a: VersionRow[], b: VersionRow[], issuedOnB: ISODate): PairDiffRow[] {
  const mapA = new Map(a.map((x) => [x.offerId, x.rev]));
  const mapB = new Map(b.map((x) => [x.offerId, x.rev]));
  const out: PairDiffRow[] = [];
  mapB.forEach((after, offerId) => {
    const before = mapA.get(offerId) ?? null;
    if (!before) {
      out.push({ offerId, changeType: 'added', before: null, after, fieldChanges: [], critical: false });
      return;
    }
    const fieldChanges = compareRevisions(before, after);
    out.push({
      offerId, changeType: fieldChanges.length ? 'modified' : 'unchanged', before, after, fieldChanges,
      critical: fieldChanges.some((f) => f.critical),
    });
  });
  mapA.forEach((before, offerId) => {
    if (!mapB.has(offerId)) {
      out.push({ offerId, changeType: classifyRemoved(before, issuedOnB), before, after: null, fieldChanges: [], critical: false });
    }
  });
  return out;
}

export const CHANGE_LABELS: Record<ChangeType, string> = {
  added: 'Added',
  modified: 'Modified',
  unchanged: 'Unchanged',
  reinstated: 'Reinstated',
  cancelled: 'Cancelled',
  expired_dropped: 'Expired & dropped',
};

export function describeRevision(r: ComparableRevision): string {
  return `${displayCase(r.description)} · ${r.mechanicLabel} · ${r.channelLabel}`;
}
