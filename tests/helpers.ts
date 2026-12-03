import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parsePromoWorkbook } from '../src/domain/parser';
import type { BaseOffer } from '../src/domain/diff';
import { toComparable } from '../src/domain/parser';

/**
 * The real sample sheets are NOT committed (they are business data and are
 * git-ignored). Tests look for them next to package.json, or in SAMPLES_DIR.
 * When they are missing, the sample-based tests are skipped.
 */
const here = dirname(fileURLToPath(import.meta.url));
export const SAMPLES_DIR = process.env.SAMPLES_DIR ?? resolve(here, '..');

export function samplePath(name: string): string {
  return join(SAMPLES_DIR, name);
}

export function hasSample(name: string): boolean {
  return existsSync(samplePath(name));
}

export function parseSample(name: string, campaignMonth?: string) {
  const buf = readFileSync(samplePath(name));
  return parsePromoWorkbook(new Uint8Array(buf), { fileName: name, campaignMonth });
}

export function asBase(name: string, campaignMonth?: string): BaseOffer[] {
  return parseSample(name, campaignMonth).offers.map((o, i) => ({ offerId: `old-${i}`, status: 'active' as const, rev: toComparable(o) }));
}

export const NOV = (v: number) => `ALL NOVEMBER 2026 PROMOS - V.${v}.xlsx`;
export const DEC1 = 'ALL DECEMBER 2026 PROMOS.xlsx';
export const DEC2 = 'ALL DECEMBER 2026 PROMOS - V.2.xlsx';
export const WAVE = 'Bloom Nov-2026 Promo Wave.xlsx';
