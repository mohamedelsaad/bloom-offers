import { BUSINESS_TZ } from '../config/app';

/** ISO calendar date "YYYY-MM-DD" (no time, no zone). */
export type ISODate = string;

const MONTHS: Record<string, number> = {
  JAN: 1, JANUARY: 1, FEB: 2, FEBRUARY: 2, MAR: 3, MARCH: 3, APR: 4, APRIL: 4, MAY: 5,
  JUN: 6, JUNE: 6, JUL: 7, JULY: 7, AUG: 8, AUGUST: 8, SEP: 9, SEPT: 9, SEPTEMBER: 9,
  OCT: 10, OCTOBER: 10, NOV: 11, NOVEMBER: 11, DEC: 12, DECEMBER: 12,
};

export function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function ymd(y: number, m: number, d: number): ISODate | null {
  if (!(y > 1900 && y < 2200 && m >= 1 && m <= 12 && d >= 1 && d <= 31)) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCMonth() !== m - 1) return null;
  return `${y}-${pad2(m)}-${pad2(d)}`;
}

/** Excel serial number -> ISO date. Handles the 1904 date system. */
export function excelSerialToISO(serial: number, date1904 = false): ISODate | null {
  if (!Number.isFinite(serial) || serial <= 0) return null;
  const epoch = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30);
  const ms = epoch + Math.floor(serial + 1e-7) * 86400000;
  const d = new Date(ms);
  return ymd(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

/**
 * Parse a date typed as text. Egyptian sheets use day/month order, so
 * "05/11/2026" is 5 November. Year may be missing ("15 Nov") -> yearHint.
 */
export function parseTextDate(raw: string, yearHint?: number): ISODate | null {
  const s = raw.trim().toUpperCase().replace(/(\d)(ST|ND|RD|TH)\b/g, '$1');
  if (!s) return null;
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) return ymd(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})(?:[-/.](\d{2,4}))?$/);
  if (m) {
    let y = m[3] ? +m[3] : yearHint ?? new Date().getFullYear();
    if (y < 100) y += 2000;
    return ymd(y, +m[2], +m[1]);
  }
  m = s.match(/^(\d{1,2})[\s-]*([A-Z]{3,9})\.?[\s,-]*(\d{2,4})?$/);
  if (m && MONTHS[m[2]]) {
    let y = m[3] ? +m[3] : yearHint ?? new Date().getFullYear();
    if (y < 100) y += 2000;
    return ymd(y, MONTHS[m[2]], +m[1]);
  }
  m = s.match(/^([A-Z]{3,9})\.?[\s-]*(\d{1,2})(?:[\s,-]+(\d{2,4}))?$/);
  if (m && MONTHS[m[1]]) {
    let y = m[3] ? +m[3] : yearHint ?? new Date().getFullYear();
    if (y < 100) y += 2000;
    return ymd(y, MONTHS[m[1]], +m[2]);
  }
  return null;
}

export function monthFromText(s: string): { month: number; year?: number } | null {
  const u = s.toUpperCase();
  const m = u.match(/\b(JANUARY|FEBRUARY|MARCH|APRIL|MAY|JUNE|JULY|AUGUST|SEPTEMBER|OCTOBER|NOVEMBER|DECEMBER|JAN|FEB|MAR|APR|JUN|JUL|AUG|SEPT?|OCT|NOV|DEC)\b[\s_-]*(\d{4})?/);
  if (!m) return null;
  return { month: MONTHS[m[1]], year: m[2] ? +m[2] : undefined };
}

/** Today's date in Cairo. */
export function todayISO(tz = BUSINESS_TZ): ISODate {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

export function addDays(iso: ISODate, n: number): ISODate {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + n));
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
}

export function daysBetween(a: ISODate, b: ISODate): number {
  const [y1, m1, d1] = a.split('-').map(Number);
  const [y2, m2, d2] = b.split('-').map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000);
}

export function monthStart(month: string): ISODate {
  return `${month}-01`;
}

export function monthEnd(month: string): ISODate {
  const [y, m] = month.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m, 0));
  return `${y}-${pad2(m)}-${pad2(dt.getUTCDate())}`;
}

/** Inclusive overlap of two date ranges, in days (0 when they do not overlap). */
export function overlapDays(aStart: ISODate, aEnd: ISODate, bStart: ISODate, bEnd: ISODate): number {
  const s = aStart > bStart ? aStart : bStart;
  const e = aEnd < bEnd ? aEnd : bEnd;
  return s > e ? 0 : daysBetween(s, e) + 1;
}

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Nov 15" or "Nov 15, 2026" when the year differs from refYear. */
export function fmtDate(iso: ISODate | null | undefined, refYear?: number): string {
  if (!iso) return '—';
  const [y, m, d] = iso.split('-').map(Number);
  const base = `${SHORT_MONTHS[m - 1]} ${d}`;
  return refYear && refYear !== y ? `${base}, ${y}` : base;
}

export function fmtRange(start: ISODate | null, end: ISODate | null): string {
  if (!start && !end) return '—';
  const y = start ? +start.slice(0, 4) : undefined;
  return `${fmtDate(start, y)} → ${fmtDate(end, y)}`;
}

export function fmtMonth(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return `${['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][m - 1]} ${y}`;
}

export function fmtDateTime(ts: string | null | undefined): string {
  if (!ts) return '—';
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: BUSINESS_TZ, day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  }).format(new Date(ts));
}
