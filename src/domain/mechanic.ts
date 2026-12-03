import { cleanSpaces, normKey } from '../lib/text';
import type { Mechanic } from './types';

export interface CellLike {
  t: 'n' | 's' | 'b' | 'e' | 'd' | 'z';
  v: unknown;
  w?: string;
  z?: string;
}

const ERROR_RE = /^#(VALUE!|N\/A|REF!|DIV\/0!|NAME\?|NUM!|NULL!|SPILL!|CALC!)/i;

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function base(raw: string): Mechanic {
  return {
    type: 'text', canon: '', label: raw, raw,
    discountPct: null, buyQty: null, getQty: null, getPct: null, fixedAmount: null, mixMatch: false,
  };
}

/**
 * Turn a PROMOTION cell into a structured mechanic. Handles the formats seen in
 * the Bloom sheets: 0.5 (formatted as %), "20%", "20% OFF", "1+50%",
 * "1+50% (MIX & MATCH)", "2+1", "40 EGP", free-gift text, multi-line tiers,
 * and Excel errors such as #VALUE!.
 */
export function parseMechanic(cell: CellLike | null): { mechanic: Mechanic; ambiguous: boolean } {
  if (!cell || cell.t === 'z' || cell.v === null || cell.v === undefined || cell.v === '') {
    const m = base('');
    return { mechanic: { ...m, type: 'unparsed', canon: 'UNPARSED:', label: 'Missing' }, ambiguous: false };
  }
  if (cell.t === 'e') {
    const raw = cell.w || '#ERROR';
    return { mechanic: { ...base(raw), type: 'unparsed', canon: `UNPARSED:${raw}`, label: `${raw} (unreadable)` }, ambiguous: false };
  }
  if (cell.t === 'n' && typeof cell.v === 'number') {
    const v = cell.v;
    const isPctFmt = (cell.z ?? '').includes('%');
    if (v > 0 && v <= 1) {
      const pct = round2(v * 100);
      return { mechanic: { ...base(cell.w || `${pct}%`), type: 'percent', canon: `PCT:${pct}`, label: `${pct}% off`, discountPct: pct }, ambiguous: false };
    }
    if (v > 1 && v <= 100) {
      return {
        mechanic: { ...base(cell.w || String(v)), type: 'percent', canon: `PCT:${round2(v)}`, label: `${round2(v)}% off`, discountPct: round2(v) },
        ambiguous: !isPctFmt,
      };
    }
    const raw = cell.w || String(v);
    return { mechanic: { ...base(raw), canon: `TEXT:${raw}` }, ambiguous: true };
  }

  const raw = cleanSpaces(cell.w ?? cell.v);
  const k = normKey(raw);
  if (ERROR_RE.test(k)) {
    return { mechanic: { ...base(raw), type: 'unparsed', canon: `UNPARSED:${k}`, label: `${raw} (unreadable)` }, ambiguous: false };
  }
  const mixMatch = /MIX\s*&\s*MATCH/.test(k);
  const core = k.replace(/\(?\s*MIX\s*&\s*MATCH\s*\)?/g, '').trim();

  let m = core.match(/^(\d+(?:\.\d+)?)\s*%\s*(OFF)?$/);
  if (m) {
    const pct = round2(+m[1]);
    return { mechanic: { ...base(raw), type: 'percent', canon: `PCT:${pct}`, label: `${pct}% off`, discountPct: pct, mixMatch }, ambiguous: false };
  }
  m = core.match(/^(\d+)\s*\+\s*(\d+(?:\.\d+)?)\s*%(\s*OFF)?$/);
  if (m) {
    const buy = +m[1];
    const pct = round2(+m[2]);
    const label = buy === 1 ? `Buy 1, 2nd at ${pct}% off` : `Buy ${buy}, next at ${pct}% off`;
    return {
      mechanic: {
        ...base(raw), type: 'bundle_pct', canon: `BUNDLE:${buy}:${pct}${mixMatch ? ':MM' : ''}`,
        label: mixMatch ? `${label} (mix & match)` : label, buyQty: buy, getQty: 1, getPct: pct, mixMatch,
      },
      ambiguous: false,
    };
  }
  m = core.match(/^(\d+)\s*\+\s*(\d+)$/);
  if (m) {
    const buy = +m[1];
    const get = +m[2];
    return {
      mechanic: {
        ...base(raw), type: 'bxgy', canon: `BXGY:${buy}:${get}${mixMatch ? ':MM' : ''}`,
        label: `Buy ${buy} get ${get} free${mixMatch ? ' (mix & match)' : ''}`, buyQty: buy, getQty: get, getPct: 100, mixMatch,
      },
      ambiguous: false,
    };
  }
  m = core.match(/^(\d+(?:\.\d+)?)\s*(EGP|LE|L\.E\.?|POUNDS?)$/);
  if (m) {
    const amt = +m[1];
    return { mechanic: { ...base(raw), type: 'fixed_egp', canon: `EGP:${amt}`, label: `${amt} EGP`, fixedAmount: amt }, ambiguous: false };
  }
  const isTiered = raw.includes('\n') || (core.match(/\d+\s*%/g)?.length ?? 0) >= 2;
  if (/\bFREE\b/.test(core) && !isTiered) {
    return { mechanic: { ...base(raw), type: 'free_gift', canon: `TEXT:${core}`, label: raw, mixMatch }, ambiguous: false };
  }
  return { mechanic: { ...base(raw), type: isTiered ? 'tiered' : 'text', canon: `TEXT:${core}`, label: raw, mixMatch }, ambiguous: false };
}

export const MECHANIC_TYPE_LABELS: Record<Mechanic['type'], string> = {
  percent: '% off',
  bundle_pct: 'Buy X, next % off',
  bxgy: 'Buy X get Y',
  fixed_egp: 'Fixed EGP',
  free_gift: 'Free gift',
  tiered: 'Tiered',
  text: 'Other',
  unparsed: 'Unreadable',
};
