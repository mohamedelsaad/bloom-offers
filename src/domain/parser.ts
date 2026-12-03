import * as XLSX from 'xlsx';
import { BRAND_ALIASES, INCENTIVE_PREFIXES } from '../config/brands';
import { excelSerialToISO, monthEnd, monthFromText, monthStart, parseTextDate, pad2, type ISODate } from '../lib/dates';
import { cleanSpaces, hashString, normKey } from '../lib/text';
import { resolveChannel } from './channel';
import { parseMechanic, type CellLike } from './mechanic';
import type { ComparableRevision, Flag, FundingPart, ParseResult, ParsedOffer } from './types';

type Field = 'description' | 'promotion' | 'branch' | 'from' | 'to' | 'terms' | 'notes';

/** Header synonyms (compared after normKey). Order matters only for readability. */
const HEADER_SYNONYMS: Record<Field, string[]> = {
  description: ['DESCRIPTION', 'DESC', 'BRAND', 'BRANDS', 'ITEM', 'ITEMS', 'PRODUCT', 'PRODUCTS', 'OFFER ON'],
  promotion: ['PROMOTION', 'PROMO', 'PROMOTIONS', 'OFFER', 'OFFERS', 'MECHANIC', 'MECHANICS', 'DISCOUNT', 'DEAL'],
  branch: ['BRANCH', 'BRANCHES', 'CHANNEL', 'CHANNELS', 'LOCATION', 'STORES'],
  from: ['FROM', 'START', 'START DATE', 'FROM DATE', 'VALID FROM'],
  to: ['TO', 'END', 'END DATE', 'TO DATE', 'VALID TO', 'TILL', 'UNTIL'],
  terms: ['TERMS & CONDITIONS', 'TERMS AND CONDITIONS', 'TERMS', 'T & C', 'T&C', 'CONDITIONS'],
  notes: ['NOTES', 'NOTE', 'REMARKS', 'REMARK', 'COMMENTS', 'FUNDING'],
};

const REQUIRED_HEADER_HITS = 4;

export interface Grid {
  rows: (CellLike | null)[][];
  date1904: boolean;
}

function readCell(ws: XLSX.WorkSheet, r: number, c: number): CellLike | null {
  const cell = ws[XLSX.utils.encode_cell({ r, c })] as XLSX.CellObject | undefined;
  if (!cell) return null;
  return { t: cell.t as CellLike['t'], v: cell.v, w: cell.w, z: typeof cell.z === 'string' ? cell.z : undefined };
}

/** Read a sheet into a 2-D array of cells, copying merged values into every merged cell. */
export function sheetToGrid(ws: XLSX.WorkSheet, date1904: boolean): Grid {
  const ref = ws['!ref'];
  if (!ref) return { rows: [], date1904 };
  const range = XLSX.utils.decode_range(ref);
  const rows: (CellLike | null)[][] = [];
  for (let r = range.s.r; r <= range.e.r; r++) {
    const row: (CellLike | null)[] = [];
    for (let c = range.s.c; c <= Math.min(range.e.c, range.s.c + 40); c++) row.push(readCell(ws, r, c));
    rows.push(row);
  }
  for (const m of ws['!merges'] ?? []) {
    const src = rows[m.s.r - range.s.r]?.[m.s.c - range.s.c] ?? null;
    for (let r = m.s.r; r <= m.e.r; r++) {
      for (let c = m.s.c; c <= m.e.c; c++) {
        const rr = r - range.s.r;
        const cc = c - range.s.c;
        if (rows[rr] && cc < rows[rr].length && (r !== m.s.r || c !== m.s.c)) rows[rr][cc] = src;
      }
    }
  }
  return { rows, date1904 };
}

export function cellText(cell: CellLike | null): string {
  if (!cell || cell.v === null || cell.v === undefined) return '';
  if (cell.t === 'e') return cell.w || '#ERROR';
  if (cell.t === 's') return cleanSpaces(cell.v);
  return cleanSpaces(cell.w ?? cell.v);
}

function isBlankRow(row: (CellLike | null)[]): boolean {
  return row.every((c) => {
    const t = cellText(c);
    return t === '' || /^[-–—_.\s]+$/.test(t);
  });
}

function matchHeader(text: string): Field | null {
  const k = normKey(text).replace(/:$/, '');
  if (!k) return null;
  for (const f of Object.keys(HEADER_SYNONYMS) as Field[]) {
    if (HEADER_SYNONYMS[f].some((s) => normKey(s) === k)) return f;
  }
  return null;
}

export function findHeader(grid: Grid, maxScan = 25): { row: number; cols: Partial<Record<Field, number>> } | null {
  for (let r = 0; r < Math.min(grid.rows.length, maxScan); r++) {
    const cols: Partial<Record<Field, number>> = {};
    grid.rows[r].forEach((cell, c) => {
      const f = matchHeader(cellText(cell));
      if (f && cols[f] === undefined) cols[f] = c;
    });
    if (Object.keys(cols).length >= REQUIRED_HEADER_HITS && cols.description !== undefined) return { row: r, cols };
  }
  return null;
}

function readDate(cell: CellLike | null, date1904: boolean, yearHint?: number): { iso: ISODate | null; fromText: boolean } {
  if (!cell || cell.v === null || cell.v === undefined || cell.v === '') return { iso: null, fromText: false };
  if (cell.t === 'n' && typeof cell.v === 'number') return { iso: excelSerialToISO(cell.v, date1904), fromText: false };
  if (cell.t === 'd' && cell.v instanceof Date) {
    const d = cell.v;
    return { iso: `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`, fromText: false };
  }
  const t = cellText(cell);
  return { iso: parseTextDate(t, yearHint), fromText: true };
}

export function splitDescription(description: string): { brand: string; scope: string; isIncentive: boolean } {
  let text = normKey(description);
  let isIncentive = false;
  for (const p of INCENTIVE_PREFIXES) {
    if (text.startsWith(p)) {
      isIncentive = true;
      text = text.slice(p.length).replace(/^[:\-\s]+/, '');
      break;
    }
  }
  const paren = text.indexOf(' (');
  let brand = paren > 0 ? text.slice(0, paren) : text;
  let scope = paren > 0 ? text.slice(paren + 2).replace(/\)\s*$/, '').trim() : '';
  if (paren > 0 && text.endsWith(')') === false) {
    scope = text.slice(paren + 1).trim();
  }
  brand = brand.trim();
  brand = BRAND_ALIASES[brand] ?? brand;
  return { brand, scope, isIncentive };
}

export function parseFunding(notes: string): FundingPart[] {
  const parts: FundingPart[] = [];
  const k = normKey(notes);
  for (const seg of k.split(/\s+-\s+|\s*\|\s*|,|\/|\bAND\b/)) {
    const s = seg.trim();
    let m = s.match(/^(\d+(?:\.\d+)?)\s*%\s*([A-Z][A-Z&.' ]{1,20})$/);
    if (m) {
      parts.push({ party: m[2].trim(), pct: +m[1] });
      continue;
    }
    m = s.match(/^([A-Z][A-Z&.' ]{1,20}?)\s*(\d+(?:\.\d+)?)\s*%$/);
    if (m) parts.push({ party: m[1].trim(), pct: +m[2] });
  }
  return parts.filter((p) => !/OFFER|MAX|ITEM/.test(p.party));
}

function normTerms(t: string): string {
  const k = normKey(t);
  if (!k || /^[-–—]+$/.test(k)) return '';
  return k.replace(/\bMANUALY\b/g, 'MANUALLY').replace(/\bMANNUALLY\b/g, 'MANUALLY').replace(/\bOFFFERS\b/g, 'OFFERS');
}

export function toComparable(o: ParsedOffer): ComparableRevision {
  return {
    identityKey: o.identityKey,
    brandKey: o.brandKey,
    scopeKey: o.scopeKey,
    description: o.description,
    channelCode: o.channel.code,
    channelLabel: o.channel.label,
    mechanicCanon: o.mechanic.canon,
    mechanicLabel: o.mechanic.label,
    startDate: o.startDate,
    endDate: o.endDate,
    terms: o.terms,
    termsKey: o.termsKey,
    notes: o.notes,
    notesKey: o.notesKey,
  };
}

export function criticalSignature(r: Pick<ComparableRevision, 'mechanicCanon' | 'startDate' | 'endDate' | 'channelCode' | 'scopeKey'>): string {
  return JSON.stringify([r.mechanicCanon, r.startDate, r.endDate, r.channelCode, r.scopeKey]);
}

export interface ParseOptions {
  fileName: string;
  /** 'YYYY-MM' – used for the "spans months" flag and as the year hint for text dates. */
  campaignMonth?: string | null;
}

function detectLabel(fileName: string): string | null {
  const m = fileName.match(/\bV(?:ERSION)?\s*[.\-_ ]?\s*(\d+(?:\.\d+)?)\b/i);
  return m ? `V.${m[1]}` : null;
}

/** Parse a monthly promo workbook (ArrayBuffer / Uint8Array). */
export function parsePromoWorkbook(data: ArrayBuffer | Uint8Array, opts: ParseOptions): ParseResult {
  const wb = XLSX.read(data instanceof ArrayBuffer ? new Uint8Array(data) : data, {
    type: 'array', cellDates: false, cellNF: true, cellText: true,
  });
  const date1904 = Boolean((wb.Workbook as { WBProps?: { date1904?: boolean } } | undefined)?.WBProps?.date1904);
  const warnings: string[] = [];

  let chosen: { name: string; grid: Grid; header: NonNullable<ReturnType<typeof findHeader>> } | null = null;
  for (const name of wb.SheetNames) {
    const grid = sheetToGrid(wb.Sheets[name], date1904);
    const header = findHeader(grid);
    if (header) {
      if (!chosen) chosen = { name, grid, header };
      else warnings.push(`Sheet "${name}" also looks like a promo list and was ignored. Only "${chosen.name}" was read.`);
    }
  }
  if (!chosen) {
    throw new Error('Could not find the header row (DESCRIPTION, PROMOTION, Branch, FROM, TO …) in any sheet of this file.');
  }
  const { name: sheetName, grid, header } = chosen;

  // Title = first non-empty text above the header row (e.g. "BLACK FRIDAY MONTH OFFERS").
  let title: string | null = null;
  for (let r = 0; r < header.row && !title; r++) {
    const t = grid.rows[r].map(cellText).find((x) => x);
    if (t) title = t;
  }

  const fileModified = (() => {
    const d = wb.Props?.ModifiedDate ?? wb.Props?.CreatedDate;
    if (!d) return null;
    const dt = new Date(d);
    return Number.isNaN(dt.getTime()) ? null : `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}`;
  })();

  const fromName = monthFromText(opts.fileName) ?? (title ? monthFromText(title) : null);
  const campaignMonth = opts.campaignMonth ?? null;
  const yearHint = campaignMonth ? +campaignMonth.slice(0, 4) : fromName?.year;

  const get = (row: (CellLike | null)[], f: Field) => (header.cols[f] === undefined ? null : row[header.cols[f]!] ?? null);

  const offers: ParsedOffer[] = [];
  for (let r = header.row + 1; r < grid.rows.length; r++) {
    const row = grid.rows[r];
    if (isBlankRow(row)) continue;
    const descCell = get(row, 'description');
    const description = cellText(descCell);
    const promoCell = get(row, 'promotion');
    // A repeated header row in the middle of the sheet.
    if (matchHeader(description) === 'description' && matchHeader(cellText(promoCell)) === 'promotion') continue;

    const flags: Flag[] = [];
    if (!description) flags.push({ code: 'missing_description', severity: 'error', message: 'Description is empty.' });

    const { brand, scope, isIncentive } = splitDescription(description);
    const { mechanic, ambiguous } = parseMechanic(promoCell);
    if (mechanic.type === 'unparsed') {
      flags.push({ code: 'unreadable_mechanic', severity: 'error', message: `Promotion cell is unreadable (${mechanic.raw || 'empty'}). Check the sheet with management.` });
    }
    if (ambiguous) {
      flags.push({ code: 'ambiguous_number', severity: 'warn', message: `Promotion "${mechanic.raw}" is a plain number; read as ${mechanic.label}.` });
    }

    const channel = resolveChannel(cellText(get(row, 'branch')));
    if (!channel.known) {
      flags.push({ code: 'unknown_channel', severity: 'warn', message: `Unknown branch value "${channel.raw}". Add it to src/config/channels.ts.` });
    } else if (channel.code.startsWith('BRANCH_')) {
      flags.push({ code: 'single_branch', severity: 'info', message: `Only one branch (${channel.label}); not on Shopify.` });
    }
    if (isIncentive) flags.push({ code: 'incentive', severity: 'info', message: 'Staff incentive, not a customer promotion.' });

    const from = readDate(get(row, 'from'), date1904, yearHint);
    const to = readDate(get(row, 'to'), date1904, yearHint);
    if (!from.iso || !to.iso) {
      flags.push({ code: 'missing_dates', severity: 'error', message: 'Start or end date is missing or unreadable.' });
    } else if (to.iso < from.iso) {
      flags.push({ code: 'end_before_start', severity: 'error', message: 'End date is before start date.' });
    }
    if (from.fromText || to.fromText) {
      flags.push({ code: 'text_date', severity: 'warn', message: 'Date typed as text; read as day/month. Please double-check.' });
    }
    if (campaignMonth && from.iso && to.iso) {
      const ms = monthStart(campaignMonth);
      const me = monthEnd(campaignMonth);
      if (to.iso < ms || from.iso > me) {
        flags.push({ code: 'outside_month', severity: 'warn', message: 'Dates fall completely outside this campaign month.' });
      } else if (from.iso < ms || to.iso > me) {
        flags.push({ code: 'spans_months', severity: 'info', message: 'Runs into another month (carry-over offer).' });
      }
    }

    const terms = cellText(get(row, 'terms'));
    const notes = cellText(get(row, 'notes'));
    const brandKey = brand;
    const scopeKey = scope;
    const identityKey = `${brandKey}|${scopeKey}|${channel.code}`;
    const termsKey = normTerms(terms);
    const notesKey = normTerms(notes);
    const crit = criticalSignature({ mechanicCanon: mechanic.canon, startDate: from.iso, endDate: to.iso, channelCode: channel.code, scopeKey });

    offers.push({
      rowNo: r + 1,
      sheetName,
      raw: {
        description, promotion: cellText(promoCell), branch: channel.raw,
        from: cellText(get(row, 'from')), to: cellText(get(row, 'to')), terms, notes,
      },
      description,
      brand,
      brandKey,
      scope,
      scopeKey,
      identityKey,
      isIncentive,
      mechanic,
      channel: isIncentive ? { ...channel, needsShopify: false } : channel,
      startDate: from.iso,
      endDate: to.iso,
      terms,
      termsKey,
      notes,
      notesKey,
      funding: parseFunding(notes),
      flags,
      criticalHash: hashString(crit),
      fullHash: hashString(`${crit}|${termsKey}|${notesKey}`),
    });
  }

  // Remove exact duplicate rows (same offer, same everything).
  const seen = new Map<string, ParsedOffer>();
  const deduped: ParsedOffer[] = [];
  let duplicatesRemoved = 0;
  for (const o of offers) {
    const k = `${o.identityKey}|${o.fullHash}`;
    const first = seen.get(k);
    if (first) {
      duplicatesRemoved++;
      const existing = first.flags.find((f) => f.code === 'duplicate_row');
      if (existing) existing.message = existing.message.replace(/^(\d+)/, (n) => String(+n + 1));
      else first.flags.push({ code: 'duplicate_row', severity: 'info', message: `1 identical row removed (row ${o.rowNo}).` });
      continue;
    }
    seen.set(k, o);
    deduped.push(o);
  }

  // Same brand, channel and dates but different mechanic = tiers of one promotion.
  const tierGroups = new Map<string, ParsedOffer[]>();
  for (const o of deduped) {
    const k = `${o.identityKey}|${o.startDate}|${o.endDate}`;
    tierGroups.set(k, [...(tierGroups.get(k) ?? []), o]);
  }
  tierGroups.forEach((g) => {
    if (g.length > 1) {
      g.forEach((o, i) => o.flags.push({ code: 'tier', severity: 'info', message: `Tier ${i + 1} of ${g.length} for the same dates.` }));
    }
  });

  // Month: file name / title, else most common start month.
  let detectedMonth: string | null = null;
  if (fromName) {
    let year = fromName.year;
    if (!year) {
      const ys = deduped.map((o) => o.startDate?.slice(0, 4)).filter(Boolean) as string[];
      year = ys.length ? +ys.sort()[Math.floor(ys.length / 2)] : new Date().getFullYear();
    }
    detectedMonth = `${year}-${pad2(fromName.month)}`;
  } else {
    const counts = new Map<string, number>();
    deduped.forEach((o) => o.startDate && counts.set(o.startDate.slice(0, 7), (counts.get(o.startDate.slice(0, 7)) ?? 0) + 1));
    detectedMonth = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  }

  return {
    fileName: opts.fileName,
    sheetName,
    headerRow: header.row + 1,
    title,
    offers: deduped,
    duplicatesRemoved,
    detectedMonth,
    detectedLabel: detectLabel(opts.fileName),
    fileModified,
    warnings,
  };
}
