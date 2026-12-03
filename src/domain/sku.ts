import * as XLSX from 'xlsx';
import { cleanSpaces, normKey } from '../lib/text';
import { cellText, sheetToGrid } from './parser';
import type { CellLike } from './mechanic';

export interface SkuItem {
  bloomCode: string | null;
  barcode: string | null;
  name: string;
  brand: string | null;
}

export type SkuListKind = 'included' | 'excluded' | 'shopify_collection' | 'catalog';

export interface ParsedSkuSheet {
  sheetName: string;
  kindGuess: SkuListKind | null;
  items: SkuItem[];
  skipped: number;
  duplicates: number;
  warnings: string[];
  source: 'bloom' | 'shopify';
}

/** Digits only, without exponent notation. Returns null + warning flag when the value lost precision. */
export function normalizeBarcode(v: unknown): { value: string | null; lossy: boolean } {
  if (v === null || v === undefined || v === '') return { value: null, lossy: false };
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) return { value: null, lossy: false };
    if (v <= 0) return { value: null, lossy: false };
    return { value: BigInt(Math.round(v)).toString(), lossy: v > Number.MAX_SAFE_INTEGER };
  }
  const s = cleanSpaces(v).replace(/^'/, '');
  if (/^\d+(\.\d+)?E\+\d+$/i.test(s)) return { value: null, lossy: true };
  const digits = s.replace(/\.0+$/, '').replace(/[^\d]/g, '');
  return { value: digits && /[1-9]/.test(digits) ? digits : null, lossy: false };
}

export function normalizeCode(v: unknown): string | null {
  if (v === null || v === undefined || v === '') return null;
  // Separator rows in the Bloom lists hold 0, displayed as "-" by the cell format.
  if (typeof v === 'number') return v > 0 ? String(Math.round(v)) : null;
  const s = cleanSpaces(v).replace(/^'/, '').replace(/\.0+$/, '');
  return s && !/^[-–—0]+$/.test(s) ? s.toUpperCase() : null;
}

/** Key used to compare barcodes: leading zeros removed so UPC-12 and EAN-13 forms match. */
export function barcodeKey(b: string | null): string | null {
  if (!b) return null;
  const k = b.replace(/^0+/, '');
  return k || null;
}

type Col = 'code' | 'barcode' | 'name' | 'brand';
const SKU_HEADERS: Record<Col, string[]> = {
  code: ['BLOOM CODE', 'CODE', 'ITEM CODE', 'SKU', 'SKU CODE', 'VARIANT SKU', 'BLOOM SKU', 'ITEM NO', 'ITEM NUMBER'],
  barcode: ['BARCODE', 'BAR CODE', 'EAN', 'EAN13', 'UPC', 'GTIN', 'VARIANT BARCODE'],
  name: ['SKU NAME', 'NAME', 'ITEM NAME', 'PRODUCT', 'PRODUCT NAME', 'DESCRIPTION', 'TITLE', 'ITEM DESCRIPTION'],
  brand: ['BRAND', 'VENDOR'],
};

function headerCol(text: string): Col | null {
  const k = normKey(text);
  for (const c of Object.keys(SKU_HEADERS) as Col[]) if (SKU_HEADERS[c].includes(k)) return c;
  return null;
}

function guessKind(sheetName: string, isShopify: boolean): SkuListKind | null {
  if (isShopify) return 'shopify_collection';
  const k = sheetName.toUpperCase();
  if (/EXCLU/.test(k)) return 'excluded';
  if (/INCLU/.test(k)) return 'included';
  if (/CATALOG|ALL ITEMS|MASTER/.test(k)) return 'catalog';
  return null;
}

export function dedupeItems(items: SkuItem[]): { items: SkuItem[]; duplicates: number } {
  const seen = new Set<string>();
  const out: SkuItem[] = [];
  let duplicates = 0;
  for (const it of items) {
    const k = barcodeKey(it.barcode) ? `b:${barcodeKey(it.barcode)}` : `c:${it.bloomCode}`;
    if (seen.has(k)) {
      duplicates++;
      continue;
    }
    seen.add(k);
    out.push(it);
  }
  return { items: out, duplicates };
}

function rawValue(cell: CellLike | null): unknown {
  if (!cell) return null;
  if (cell.t === 'n') return cell.v;
  return cellText(cell);
}

/** Read every sheet with Bloom Code / Barcode / SKU Name columns (also Shopify product CSV exports). */
export function parseSkuWorkbook(data: ArrayBuffer | Uint8Array | string, fileName = ''): ParsedSkuSheet[] {
  const wb =
    typeof data === 'string'
      ? XLSX.read(data, { type: 'string', raw: true })
      : XLSX.read(data instanceof ArrayBuffer ? new Uint8Array(data) : data, { type: 'array', cellText: true, raw: /\.csv$/i.test(fileName) });
  const out: ParsedSkuSheet[] = [];
  for (const sheetName of wb.SheetNames) {
    const grid = sheetToGrid(wb.Sheets[sheetName], false);
    let headerRow = -1;
    let cols: Partial<Record<Col, number>> = {};
    for (let r = 0; r < Math.min(grid.rows.length, 20); r++) {
      const c: Partial<Record<Col, number>> = {};
      grid.rows[r].forEach((cell, i) => {
        const h = headerCol(cellText(cell));
        if (h && c[h] === undefined) c[h] = i;
      });
      if (c.code !== undefined || c.barcode !== undefined) {
        headerRow = r;
        cols = c;
        break;
      }
    }
    if (headerRow < 0) continue;
    const headerTexts = grid.rows[headerRow].map((c) => normKey(cellText(c)));
    const isShopify = headerTexts.includes('VARIANT SKU') || headerTexts.includes('HANDLE');
    const items: SkuItem[] = [];
    const warnings: string[] = [];
    let skipped = 0;
    let lossy = 0;
    let lastTitle = '';
    for (let r = headerRow + 1; r < grid.rows.length; r++) {
      const row = grid.rows[r];
      const code = cols.code !== undefined ? normalizeCode(rawValue(row[cols.code])) : null;
      const bc = cols.barcode !== undefined ? normalizeBarcode(rawValue(row[cols.barcode])) : { value: null, lossy: false };
      let name = cols.name !== undefined ? cellText(row[cols.name]) : '';
      if (isShopify) {
        if (name) lastTitle = name;
        else name = lastTitle;
      }
      if (bc.lossy) lossy++;
      if (!code && !bc.value) {
        if (row.some((c) => cellText(c))) skipped++;
        continue;
      }
      items.push({ bloomCode: code, barcode: bc.value, name, brand: cols.brand !== undefined ? cellText(row[cols.brand]) || null : null });
    }
    if (lossy) warnings.push(`${lossy} barcode(s) were stored in scientific notation (e.g. 3.33788E+12) and could not be read. Format the column as Number with 0 decimals and re-export.`);
    const d = dedupeItems(items);
    out.push({ sheetName, kindGuess: guessKind(sheetName, isShopify), items: d.items, skipped, duplicates: d.duplicates, warnings, source: isShopify ? 'shopify' : 'bloom' });
  }
  return out;
}

/**
 * Parse pasted text: one SKU per line ("14537  3337875546430  ANTHELIOS Gel Cream")
 * or a comma/space separated run of codes or barcodes. Separator lines ("-") and
 * header lines are skipped.
 */
export function parsePastedSkus(text: string): { items: SkuItem[]; skipped: number; duplicates: number } {
  const items: SkuItem[] = [];
  let skipped = 0;
  for (const rawLine of text.split(/\r?\n/)) {
    const line = cleanSpaces(rawLine);
    if (!line || /^[-–—_.\s|,;]+$/.test(line)) continue;
    if (/BLOOM\s*CODE|BARCODE|SKU\s*NAME/i.test(line)) continue;
    const parts = line.split(/\t|;|\|/).map((p) => p.trim()).filter(Boolean);
    const hasLetters = /[A-Za-z؀-ۿ]/.test(line);
    if (!hasLetters) {
      const nums = line.split(/[\s,;|\t]+/).filter(Boolean);
      for (const n of nums) {
        const d = n.replace(/[^\d]/g, '');
        if (!d) continue;
        if (d.length >= 8) items.push({ bloomCode: null, barcode: d, name: '', brand: null });
        else items.push({ bloomCode: d, barcode: null, name: '', brand: null });
      }
      continue;
    }
    const tokens = parts.length > 1 ? parts : line.split(/\s+/);
    let code: string | null = null;
    let barcode: string | null = null;
    const nameParts: string[] = [];
    for (const t of tokens) {
      const d = t.replace(/,/g, '');
      if (/^\d{8,14}$/.test(d) && !barcode) barcode = d;
      else if (/^\d{3,7}$/.test(d) && !code && nameParts.length === 0) code = d;
      else nameParts.push(t);
    }
    if (!code && !barcode) {
      skipped++;
      continue;
    }
    items.push({ bloomCode: code, barcode, name: nameParts.join(' '), brand: null });
  }
  const d = dedupeItems(items);
  return { items: d.items, skipped, duplicates: d.duplicates };
}

class SkuIndex {
  byBarcode = new Map<string, SkuItem>();
  byCode = new Map<string, SkuItem>();
  constructor(items: SkuItem[]) {
    for (const it of items) {
      const b = barcodeKey(it.barcode);
      if (b && !this.byBarcode.has(b)) this.byBarcode.set(b, it);
      if (it.bloomCode && !this.byCode.has(it.bloomCode)) this.byCode.set(it.bloomCode, it);
    }
  }
  /** Find the matching item; reports a conflict when barcode and code point to different items. */
  find(it: SkuItem): { item: SkuItem | null; conflict: string | null } {
    const b = barcodeKey(it.barcode);
    const byB = b ? this.byBarcode.get(b) ?? null : null;
    const byC = it.bloomCode ? this.byCode.get(it.bloomCode) ?? null : null;
    if (byB && byC && byB !== byC) return { item: byB, conflict: 'Barcode and Bloom code match two different items' };
    const hit = byB ?? byC;
    if (hit && byB && it.bloomCode && hit.bloomCode && hit.bloomCode !== it.bloomCode) {
      return { item: hit, conflict: `Same barcode, different Bloom code (${hit.bloomCode} vs ${it.bloomCode})` };
    }
    if (hit && !byB && byC && b && barcodeKey(hit.barcode) && barcodeKey(hit.barcode) !== b) {
      return { item: hit, conflict: `Same Bloom code, different barcode (${hit.barcode} vs ${it.barcode})` };
    }
    return { item: hit, conflict: null };
  }
}

export interface SkuConflict {
  item: SkuItem;
  other: SkuItem | null;
  reason: string;
}

export interface SkuListDiff {
  added: SkuItem[];
  removed: SkuItem[];
  renamed: { before: SkuItem; after: SkuItem }[];
  unchanged: SkuItem[];
  conflicts: SkuConflict[];
}

/** Old list vs new list of the same offer. */
export function diffSkuLists(oldItems: SkuItem[], newItems: SkuItem[]): SkuListDiff {
  const oldIdx = new SkuIndex(oldItems);
  const matchedOld = new Set<SkuItem>();
  const res: SkuListDiff = { added: [], removed: [], renamed: [], unchanged: [], conflicts: [] };
  for (const it of newItems) {
    const { item, conflict } = oldIdx.find(it);
    if (conflict) res.conflicts.push({ item: it, other: item, reason: conflict });
    if (!item) {
      res.added.push(it);
      continue;
    }
    matchedOld.add(item);
    if (normKey(item.name) !== normKey(it.name) && item.name && it.name) res.renamed.push({ before: item, after: it });
    else res.unchanged.push(it);
  }
  res.removed = oldItems.filter((o) => !matchedOld.has(o));
  return res;
}

export interface ReconcileInput {
  mode: 'included' | 'excluded';
  /** The offer's current Included / Excluded list. */
  target: SkuItem[];
  /** Previous version of the Excluded list (lets us find SKUs that are no longer excluded). */
  previousTarget?: SkuItem[];
  /** Optional full brand catalogue: with an Excluded list, ADD = catalogue − excluded − collection. */
  catalog?: SkuItem[];
  /** What is in the Shopify collection today. */
  collection: SkuItem[];
}

export interface ReconcileResult {
  add: SkuItem[];
  remove: SkuItem[];
  unchanged: SkuItem[];
  conflicts: SkuConflict[];
  notes: string[];
}

/** Turn offer rules + current Shopify collection into an ADD / REMOVE plan. */
export function reconcileCollection(input: ReconcileInput): ReconcileResult {
  const colIdx = new SkuIndex(input.collection);
  const targetIdx = new SkuIndex(input.target);
  const conflicts: SkuConflict[] = [];
  const notes: string[] = [];
  const inCollection = (it: SkuItem) => {
    const r = colIdx.find(it);
    if (r.conflict) conflicts.push({ item: it, other: r.item, reason: r.conflict });
    return r.item;
  };

  if (input.mode === 'included') {
    const add: SkuItem[] = [];
    const unchanged: SkuItem[] = [];
    const matchedCol = new Set<SkuItem>();
    for (const it of input.target) {
      const hit = inCollection(it);
      if (hit) {
        matchedCol.add(hit);
        unchanged.push(it);
      } else add.push(it);
    }
    const remove = input.collection.filter((c) => !matchedCol.has(c));
    return { add, remove, unchanged, conflicts, notes };
  }

  // Excluded list: excluded SKUs must NOT be in the discount collection.
  const remove: SkuItem[] = [];
  const removedSet = new Set<SkuItem>();
  for (const it of input.target) {
    const hit = inCollection(it);
    if (hit) {
      remove.push(hit.name ? hit : it);
      removedSet.add(hit);
    }
  }
  let add: SkuItem[] = [];
  if (input.catalog?.length) {
    add = input.catalog.filter((c) => !targetIdx.find(c).item && !colIdx.find(c).item);
    notes.push('ADD = full brand catalogue minus excluded SKUs minus what is already in the collection.');
  } else if (input.previousTarget?.length) {
    add = input.previousTarget.filter((p) => !targetIdx.find(p).item && !colIdx.find(p).item);
    notes.push('ADD = SKUs that were excluded in the previous list version but are no longer excluded.');
  } else {
    notes.push('No previous list version or brand catalogue: only removals can be calculated. Upload the full brand catalogue to also see what to add.');
  }
  const unchanged = input.collection.filter((c) => !removedSet.has(c));
  return { add, remove, unchanged, conflicts, notes };
}

export function skuLines(items: SkuItem[], field: 'barcode' | 'bloomCode', sep: 'comma' | 'line'): string {
  const vals = items.map((i) => i[field]).filter((v): v is string => Boolean(v));
  return vals.join(sep === 'comma' ? ', ' : '\n');
}

/**
 * A workbook with both an INCLUDED and an EXCLUDED tab (e.g. "Bloom Nov-2026 Promo Wave.xlsx").
 * Returns the two tabs, or null when the file does not have both.
 */
export function detectIncludedExcluded(sheets: ParsedSkuSheet[]): { included: ParsedSkuSheet; excluded: ParsedSkuSheet } | null {
  const included = sheets.find((s) => s.kindGuess === 'included' && s.items.length);
  const excluded = sheets.find((s) => s.kindGuess === 'excluded' && s.items.length);
  return included && excluded ? { included, excluded } : null;
}
