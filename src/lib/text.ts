/** Replace non-breaking / odd spaces, collapse whitespace, trim. Keeps case. */
export function cleanSpaces(input: unknown): string {
  if (input === null || input === undefined) return '';
  return String(input)
    .replace(/[   ​﻿\t]/g, ' ')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.replace(/ {2,}/g, ' ').trim())
    .filter((l, i, arr) => l.length > 0 || (i > 0 && i < arr.length - 1))
    .join('\n')
    .trim();
}

/**
 * Canonical upper-case key used for matching. Normalises spacing around
 * brackets, "&", "|", "+" and " - " separators so that
 * "DERMACTIVE( ACTI GLOW)" and "DERMACTIVE (ACTI GLOW)" give the same key.
 */
export function normKey(input: unknown): string {
  return cleanSpaces(input)
    .toUpperCase()
    .replace(/\n+/g, ' ')
    .replace(/[‘’`´]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s*\(\s*/g, ' (')
    .replace(/\s*\)/g, ')')
    .replace(/\s*&\s*/g, ' & ')
    .replace(/\s*\|\s*/g, ' | ')
    .replace(/\s*\+\s*/g, ' + ')
    .replace(/\s+-\s*|\s*-\s+/g, ' - ')
    .replace(/\s*,\s*/g, ', ')
    .replace(/ {2,}/g, ' ')
    .replace(/^\(/, '(')
    .trim();
}

function bigrams(s: string): Map<string, number> {
  const m = new Map<string, number>();
  const t = s.replace(/[^A-Z0-9؀-ۿ]+/gi, ' ').trim();
  for (let i = 0; i < t.length - 1; i++) {
    const g = t.slice(i, i + 2);
    m.set(g, (m.get(g) ?? 0) + 1);
  }
  return m;
}

/** Sørensen–Dice similarity on character bigrams (0..1). Robust to small typos and spacing. */
export function similarity(a: string, b: string): number {
  const A = normKey(a);
  const B = normKey(b);
  if (A === B) return 1;
  if (A.length < 2 || B.length < 2) return 0;
  const ga = bigrams(A);
  const gb = bigrams(B);
  let inter = 0;
  let total = 0;
  ga.forEach((n, g) => {
    total += n;
    const o = gb.get(g);
    if (o) inter += Math.min(n, o);
  });
  gb.forEach((n) => (total += n));
  return total === 0 ? 0 : (2 * inter) / total;
}

/** Small, fast, deterministic string hash (cyrb53) returned as hex. */
export function hashString(str: string, seed = 0): string {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, '0');
}

/** Title-case for display of SHOUTED brand names, keeping short all-caps tokens (ACM, OGX). */
export function displayCase(s: string): string {
  if (!s) return s;
  if (/[؀-ۿ]/.test(s)) return s;
  if (s !== s.toUpperCase()) return s;
  return s
    .toLowerCase()
    .replace(/(^|[\s(\-|&/+])([a-z])/g, (_m, p: string, c: string) => p + c.toUpperCase())
    .replace(/\b(Acm|Ogx|Spf|Ha|Uv|Tt|Egp|Mac|Lrp|Bb|Cc)\b/g, (w) => w.toUpperCase());
}

/** A sheet NOTES / TERMS cell worth showing: not empty and not a placeholder dash. */
export function meaningfulNote(s: string | null | undefined): string {
  const t = cleanSpaces(s ?? '');
  return /^[-–—_.\s]*$/.test(t) ? '' : t;
}
