import { describe, expect, it } from 'vitest';
import { parseMechanic } from '../src/domain/mechanic';
import { resolveChannel } from '../src/domain/channel';
import { parseFunding, splitDescription } from '../src/domain/parser';
import { normKey } from '../src/lib/text';
import { excelSerialToISO, parseTextDate } from '../src/lib/dates';
import { DEC1, DEC2, NOV, hasSample, parseSample } from './helpers';

describe('mechanic parsing', () => {
  const n = (v: number) => ({ t: 'n' as const, v, z: '0%' });
  const s = (v: string) => ({ t: 's' as const, v });
  it('reads decimals formatted as percent', () => {
    expect(parseMechanic(n(0.5)).mechanic).toMatchObject({ type: 'percent', canon: 'PCT:50', discountPct: 50 });
  });
  it('treats "20%" and "20% OFF" and 0.2 as the same', () => {
    const a = parseMechanic(s('20%')).mechanic.canon;
    expect(parseMechanic(s('20% OFF')).mechanic.canon).toBe(a);
    expect(parseMechanic(n(0.2)).mechanic.canon).toBe(a);
  });
  it('reads bundles, buy-x-get-y, EGP and mix & match', () => {
    expect(parseMechanic(s('1+50%')).mechanic).toMatchObject({ type: 'bundle_pct', buyQty: 1, getPct: 50 });
    expect(parseMechanic(s('1+50% (MIX & MATCH)')).mechanic).toMatchObject({ type: 'bundle_pct', mixMatch: true, canon: 'BUNDLE:1:50:MM' });
    expect(parseMechanic(s('2+1')).mechanic).toMatchObject({ type: 'bxgy', buyQty: 2, getQty: 1 });
    expect(parseMechanic(s('40 EGP')).mechanic).toMatchObject({ type: 'fixed_egp', fixedAmount: 40 });
  });
  it('flags Excel errors', () => {
    expect(parseMechanic({ t: 'e', v: 15, w: '#VALUE!' }).mechanic.type).toBe('unparsed');
    expect(parseMechanic(s('#VALUE!')).mechanic.type).toBe('unparsed');
  });
  it('recognises tiers and free gifts', () => {
    expect(parseMechanic(s('Buy 2 PERFUMES - GET 10% + 15%\n10% OFF the higher')).mechanic.type).toBe('tiered');
    expect(parseMechanic(s('BUY 1 PRODUCT GET GROW BROW SERUM FREE')).mechanic.type).toBe('free_gift');
  });
});

describe('channels', () => {
  it('maps every value seen in the samples', () => {
    expect(resolveChannel('ALL BRANCHES')).toMatchObject({ code: 'ALL_BRANCHES', needsShopify: true });
    expect(resolveChannel('ALL BRANCHES + INSTASHOP')).toMatchObject({ code: 'ALL_BRANCHES_INSTASHOP', needsShopify: true });
    expect(resolveChannel('ONLINE ONLY')).toMatchObject({ group: 'online', needsShopify: true });
    expect(resolveChannel('ONLINE + INSTASHOP')).toMatchObject({ code: 'ONLINE_INSTASHOP', needsShopify: true });
    expect(resolveChannel('IN-STORE ONLY')).toMatchObject({ group: 'in_store', needsShopify: false });
    expect(resolveChannel('BOOTH ONLY')).toMatchObject({ code: 'BOOTH_ONLY', needsShopify: false });
    expect(resolveChannel('ALMAZA ONLY')).toMatchObject({ code: 'BRANCH_ALMAZA', needsShopify: false, known: true });
    expect(resolveChannel('E-commerce')).toMatchObject({ group: 'online' });
    expect(resolveChannel('Pop-up kiosk')).toMatchObject({ known: false });
  });
});

describe('text and dates', () => {
  it('normalises spacing and brackets', () => {
    expect(normKey('DERMACTIVE( ACTI GLOW)')).toBe(normKey('Dermactive (ACTI GLOW) '));
    expect(normKey('MIX &MATCH')).toBe('MIX & MATCH');
  });
  it('splits brand and scope and applies aliases', () => {
    expect(splitDescription('EUCERIN (ALL EXCEPT DUAL SERUM)')).toMatchObject({ brand: 'EUCERIN', scope: 'ALL EXCEPT DUAL SERUM' });
    expect(splitDescription('INCENTIVE: NOW FOODS (SPECIFIC ITEMS)')).toMatchObject({ brand: 'NOW FOODS', isIncentive: true });
    expect(splitDescription('DOLCE & GABANNA').brand).toBe('DOLCE & GABBANA');
  });
  it('parses funding splits in both orders', () => {
    expect(parseFunding('10% BLOOM - 40% MAC')).toEqual([{ party: 'BLOOM', pct: 10 }, { party: 'MAC', pct: 40 }]);
    expect(parseFunding('MAC 45% - BLOOM 10%')).toEqual([{ party: 'MAC', pct: 45 }, { party: 'BLOOM', pct: 10 }]);
    expect(parseFunding('MAX 3 OFFERS PER RECEIPT')).toEqual([]);
  });
  it('converts Excel serials and day/month text', () => {
    expect(excelSerialToISO(46327)).toBe('2026-11-01');
    expect(parseTextDate('05/11/2026')).toBe('2026-11-05');
    expect(parseTextDate('15 Nov', 2026)).toBe('2026-11-15');
  });
});

describe.runIf(hasSample(NOV(8)))('real November sheets', () => {
  it('finds the header under the merged title and reads every row', () => {
    const r = parseSample(NOV(8), '2026-11');
    expect(r.headerRow).toBe(2);
    expect(r.title).toBe('BLACK FRIDAY MONTH OFFERS');
    expect(r.offers).toHaveLength(187);
    expect(r.detectedMonth).toBe('2026-11');
    expect(r.detectedLabel).toBe('V.8');
  });
  it('flags the #VALUE! Now Foods incentive and carry-over Vichy rows', () => {
    const r = parseSample(NOV(8), '2026-11');
    const now = r.offers.find((o) => o.brandKey === 'NOW FOODS')!;
    expect(now.isIncentive).toBe(true);
    expect(now.flags.map((f) => f.code)).toContain('unreadable_mechanic');
    const vichy = r.offers.find((o) => o.description.includes('58746'))!;
    expect(vichy.startDate).toBe('2026-10-01');
    expect(vichy.endDate).toBe('2026-12-31');
    expect(vichy.flags.map((f) => f.code)).toContain('spans_months');
  });
  it('maps ALMAZA ONLY to a single branch outside the Shopify queue', () => {
    const r = parseSample(NOV(8), '2026-11');
    const almaza = r.offers.find((o) => o.channel.raw === 'ALMAZA ONLY')!;
    expect(almaza.channel.needsShopify).toBe(false);
  });
});

describe.runIf(hasSample(DEC2))('real December sheets', () => {
  it('keeps the three perfume tiers', () => {
    const r = parseSample(DEC2, '2026-12');
    const tiers = r.offers.filter((o) => o.brandKey === 'ALL PERFUMES' && o.channel.code === 'IN_STORE_ONLY');
    expect(tiers).toHaveLength(3);
    tiers.forEach((t) => expect(t.flags.map((f) => f.code)).toContain('tier'));
    expect(r.offers).toHaveLength(58);
  });
  it('detects the first December file as version-less', () => {
    expect(parseSample(DEC1, '2026-12').detectedLabel).toBeNull();
  });
});
