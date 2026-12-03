import { describe, expect, it } from 'vitest';
import { compareRevisions, diffAgainstBase } from '../src/domain/diff';
import { toComparable } from '../src/domain/parser';
import { DEC1, DEC2, NOV, asBase, hasSample, parseSample } from './helpers';

describe.runIf(hasSample(NOV(5)))('November version history', () => {
  it('V.5 -> V.6: 3 added, Shaan and Starville changed from 1+50% to 2+1', () => {
    const d = diffAgainstBase(asBase(NOV(5), '2026-11'), parseSample(NOV(6), '2026-11').offers, { issuedOn: '2026-11-17' });
    expect(d.counts.added).toBe(3);
    expect(d.counts.modified).toBe(2);
    expect(d.counts.cancelled + d.counts.expired_dropped).toBe(0);
    const next = parseSample(NOV(6), '2026-11').offers;
    const mods = d.matches.filter((m) => m.changeType === 'modified').map((m) => next[m.newIndex].brandKey).sort();
    expect(mods).toEqual(['SHAAN', 'STARVILLE']);
    const shaan = d.matches.find((m) => next[m.newIndex].brandKey === 'SHAAN')!;
    expect(shaan.critical).toBe(true);
    expect(shaan.fieldChanges[0]).toMatchObject({ field: 'mechanic', critical: true });
  });

  it('V.7 -> V.8: 13 added, 16 finished waves are "expired and dropped", nothing cancelled', () => {
    const d = diffAgainstBase(asBase(NOV(7), '2026-11'), parseSample(NOV(8), '2026-11').offers, { issuedOn: '2026-11-22' });
    expect(d.counts.added).toBe(13);
    expect(d.counts.expired_dropped).toBe(16);
    expect(d.counts.cancelled).toBe(0);
    expect(d.counts.modified).toBe(0);
  });

  it('the same removals count as cancellations if V.8 had been issued on Nov 18', () => {
    const d = diffAgainstBase(asBase(NOV(7), '2026-11'), parseSample(NOV(8), '2026-11').offers, { issuedOn: '2026-11-18' });
    expect(d.counts.cancelled).toBe(16);
  });

  it('Avrelle: the 22-28 Nov wave keeps its identity when the 1-21 Nov wave disappears', () => {
    const base = asBase(NOV(7), '2026-11');
    const next = parseSample(NOV(8), '2026-11').offers;
    const d = diffAgainstBase(base, next, { issuedOn: '2026-11-22' });
    const i = next.findIndex((o) => o.brandKey === 'AVRELLE' && o.channel.code === 'ALL_BRANCHES');
    const m = d.matches[i];
    const old = base.find((b) => b.offerId === m.offerId)!;
    expect(old.rev.startDate).toBe('2026-11-22');
    expect(m.changeType).toBe('unchanged');
  });

  it('a version compared with itself is all unchanged', () => {
    const d = diffAgainstBase(asBase(NOV(8), '2026-11'), parseSample(NOV(8), '2026-11').offers, { issuedOn: '2026-11-22' });
    expect(d.counts.unchanged).toBe(187);
  });
});

describe.runIf(hasSample(DEC2))('December V.1 -> V.2', () => {
  it('23 added and no false "modified" from APPLY MANUALY vs APPLY MANUALLY', () => {
    const d = diffAgainstBase(asBase(DEC1, '2026-12'), parseSample(DEC2, '2026-12').offers, { issuedOn: '2026-12-02' });
    expect(d.counts.added).toBe(23);
    expect(d.counts.modified).toBe(0);
    expect(d.counts.unchanged).toBe(35);
  });
});

describe.runIf(hasSample(NOV(8)))('synthetic edits on real rows', () => {
  const base = () => asBase(NOV(8), '2026-11');
  const next = () => parseSample(NOV(8), '2026-11').offers;

  it('end date extension is a critical modification with old and new values', () => {
    const n = next();
    const i = n.findIndex((o) => o.brandKey === 'DERMACY');
    n[i] = { ...n[i], endDate: '2026-11-30' };
    const d = diffAgainstBase(base(), n, { issuedOn: '2026-11-22' });
    expect(d.matches[i].changeType).toBe('modified');
    expect(d.matches[i].fieldChanges).toEqual([
      expect.objectContaining({ field: 'end_date', old: 'Nov 25', new: 'Nov 30', critical: true }),
    ]);
  });

  it('a renamed brand is suggested, not auto-merged, and can be confirmed', () => {
    const b = base();
    const n = next();
    const i = n.findIndex((o) => o.brandKey === 'NEUTROGENA RETINOL BOOST');
    n[i] = { ...n[i], brandKey: 'NEUTROGENA RETINOL BOOSTER', identityKey: n[i].identityKey.replace('BOOST|', 'BOOSTER|'), description: 'NEUTROGENA RETINOL BOOSTER' };
    const d = diffAgainstBase(b, n, { issuedOn: '2026-11-01' });
    expect(d.matches[i].changeType).toBe('added');
    expect(d.counts.cancelled).toBe(1);
    const sug = d.suggestions.find((s) => s.newIndex === i);
    expect(sug?.kind).toBe('possible_rename');
    const d2 = diffAgainstBase(b, n, { issuedOn: '2026-11-01', forcedPairs: new Map([[i, sug!.offerId]]) });
    expect(d2.matches[i].changeType).toBe('modified');
    expect(d2.counts.cancelled).toBe(0);
  });

  it('terms spelling alone is not a change', () => {
    const r = toComparable(next()[0]);
    expect(compareRevisions(r, { ...r, terms: 'APPLY MANUALLY', termsKey: r.termsKey })).toEqual([]);
  });
});
