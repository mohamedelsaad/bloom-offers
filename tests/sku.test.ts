import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { detectIncludedExcluded, diffSkuLists, normalizeBarcode, parsePastedSkus, parseSkuWorkbook, reconcileCollection, skuLines, type SkuItem } from '../src/domain/sku';
import { WAVE, hasSample, samplePath } from './helpers';

const it1 = (code: string, barcode: string, name = ''): SkuItem => ({ bloomCode: code, barcode, name, brand: null });

describe('barcodes', () => {
  it('keeps 13-digit numbers exact and rejects scientific notation', () => {
    expect(normalizeBarcode(3337875546430).value).toBe('3337875546430');
    expect(normalizeBarcode('3.33788E+12').lossy).toBe(true);
    expect(normalizeBarcode("'3337875546430").value).toBe('3337875546430');
  });
});

describe('paste parsing', () => {
  it('reads code / barcode / name lines and skips separators', () => {
    const r = parsePastedSkus('Bloom Code\tBarcode\tSKU Name\n14537\t3337875546430\tANTHELIOS Gel Cream 50ml\n-\t-\t-\n45342 3337875597272 CERAVE Eye Cream 0.5oz\n');
    expect(r.items).toEqual([
      it1('14537', '3337875546430', 'ANTHELIOS Gel Cream 50ml'),
      it1('45342', '3337875597272', 'CERAVE Eye Cream 0.5oz'),
    ]);
  });
  it('reads a comma separated run of barcodes', () => {
    expect(parsePastedSkus('3337875546430, 3337875797597,3337875761031').items).toHaveLength(3);
  });
});

describe.runIf(hasSample(WAVE))('Promo Wave workbook', () => {
  it('reads INCLUDED and EXCLUDED sheets and skips the 0 / "-" separator rows', () => {
    const sheets = parseSkuWorkbook(new Uint8Array(readFileSync(samplePath(WAVE))), WAVE);
    const inc = sheets.find((s) => s.sheetName === 'INCLUDED')!;
    const exc = sheets.find((s) => s.sheetName === 'EXCLUDED')!;
    expect(inc.kindGuess).toBe('included');
    expect(inc.items).toHaveLength(78);
    expect(exc.kindGuess).toBe('excluded');
    expect(exc.items).toHaveLength(42);
    expect(exc.items[0]).toEqual({ bloomCode: '14537', barcode: '3337875546430', name: 'ANTHELIOS Gel Cream 50ml', brand: null });
    expect(exc.items.at(-1)!.name).toBe('Densi Range Kit, 25% Off');
  });

  it('detects the INCLUDED + EXCLUDED pair for a one-click import', () => {
    const pair = detectIncludedExcluded(parseSkuWorkbook(new Uint8Array(readFileSync(samplePath(WAVE))), WAVE));
    expect(pair?.included.sheetName).toBe('INCLUDED');
    expect(pair?.excluded.sheetName).toBe('EXCLUDED');
  });
});

describe('INCLUDED / EXCLUDED detection', () => {
  const sheet = (sheetName: string, kindGuess: 'included' | 'excluded' | null, n = 1) => ({
    sheetName, kindGuess, items: Array.from({ length: n }, (_, i) => it1(String(i + 1), '')), skipped: 0, duplicates: 0, warnings: [], source: 'bloom' as const,
  });
  it('needs both tabs with SKUs', () => {
    expect(detectIncludedExcluded([sheet('INCLUDED', 'included')])).toBeNull();
    expect(detectIncludedExcluded([sheet('INCLUDED', 'included'), sheet('EXCLUDED', 'excluded', 0)])).toBeNull();
    expect(detectIncludedExcluded([sheet('Sheet1', null), sheet('Excluded items', 'excluded'), sheet('Included', 'included')])?.excluded.sheetName).toBe('Excluded items');
  });
});

describe('list diff and reconciliation', () => {
  const a = it1('1', '1000000000001', 'A');
  const b = it1('2', '1000000000002', 'B');
  const c = it1('3', '1000000000003', 'C');
  const d = it1('4', '1000000000004', 'D');

  it('diffs two versions of a list', () => {
    const r = diffSkuLists([a, b, c], [a, { ...b, name: 'B new' }, d]);
    expect(r.added).toEqual([d]);
    expect(r.removed).toEqual([c]);
    expect(r.renamed).toHaveLength(1);
    expect(r.unchanged).toEqual([a]);
  });

  it('included list: add missing, remove extras', () => {
    const r = reconcileCollection({ mode: 'included', target: [a, b, c], collection: [b, c, d] });
    expect(r.add).toEqual([a]);
    expect(r.remove).toEqual([d]);
    expect(r.unchanged).toHaveLength(2);
  });

  it('excluded list: remove excluded, add the ones no longer excluded', () => {
    const r = reconcileCollection({ mode: 'excluded', target: [a], previousTarget: [a, b], collection: [a, c, d] });
    expect(r.remove.map((x) => x.bloomCode)).toEqual(['1']);
    expect(r.add).toEqual([b]);
    expect(r.unchanged).toHaveLength(2);
  });

  it('matches by Bloom code when barcode is missing and reports conflicts', () => {
    const r = reconcileCollection({ mode: 'included', target: [it1('2', '')], collection: [b] });
    expect(r.unchanged).toHaveLength(1);
    const r2 = reconcileCollection({ mode: 'included', target: [it1('9', '1000000000002')], collection: [b] });
    expect(r2.conflicts).toHaveLength(1);
  });

  it('formats copy lines', () => {
    expect(skuLines([a, b], 'barcode', 'comma')).toBe('1000000000001, 1000000000002');
    expect(skuLines([a, b], 'bloomCode', 'line')).toBe('1\n2');
  });
});
