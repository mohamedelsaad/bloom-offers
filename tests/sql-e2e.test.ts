/**
 * Optional end-to-end test of the SQL write path against a real Postgres that
 * has the migrations applied. Runs only when PG_TEST=1 and psql can reach the
 * database given by PGHOST/PGPORT/PGUSER/PGDATABASE.
 */
import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { diffAgainstBase, type BaseOffer } from '../src/domain/diff';
import { buildIngestPayload, revisionToComparable } from '../src/data/payload';
import { NOV, hasSample, parseSample } from './helpers';

const enabled = process.env.PG_TEST === '1' && hasSample(NOV(5));

function sql(q: string): string {
  return execFileSync('psql', ['-X', '-q', '-t', '-A', '-v', 'ON_ERROR_STOP=1'], { input: q, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();
}

function lit(s: string): string {
  return `'${s.replace(/'/g, "''")}'`;
}

function loadBase(month: string): { base: BaseOffer[]; latest: string | null } {
  const rows = sql(`select coalesce(json_agg(json_build_object('id', o.id, 'status', o.status, 'r', to_jsonb(r))), '[]')
    from offers o join offer_revisions r on r.id = o.current_revision_id
    join campaigns c on c.id = o.campaign_id where c.month = '${month}-01'`);
  const latest = sql(`select v.id from sheet_versions v join campaigns c on c.id = v.campaign_id where c.month = '${month}-01' order by seq desc limit 1`) || null;
  const base = (JSON.parse(rows) as { id: string; status: BaseOffer['status']; r: never }[]).map((x) => ({
    offerId: x.id, status: x.status, rev: revisionToComparable(x.r),
  }));
  return { base, latest };
}

function ingest(file: string, issuedOn: string, label: string) {
  const parsed = parseSample(file, '2026-11');
  const { base, latest } = loadBase('2026-11');
  const diff = diffAgainstBase(base, parsed.offers, { issuedOn });
  const payload = buildIngestPayload({
    campaignMonth: '2026-11', campaignTitle: parsed.title, label, fileName: file, fileSha256: `sha-${label}`,
    storagePath: null, issuedOn, baseVersionId: latest,
  }, parsed, diff);
  sql(`select ingest_version(${lit(JSON.stringify(payload))}::jsonb)`);
  return diff;
}

describe.runIf(enabled)('SQL ingest round trip', () => {
  it('ingests V.5 to V.8, carries Done state and raises alerts', () => {
    sql(`set client_min_messages = warning; truncate campaigns, sheet_versions, offers, offer_revisions, diff_items, shopify_execution, execution_events cascade`);
    ingest(NOV(5), '2026-11-14', 'V.5');
    expect(sql(`select count(*) from offers`)).toBe('174');

    // Mark Shaan (changes in V.6) and Dermacy (unchanged) as Done.
    const shaan = sql(`select offer_id from offer_overview where brand_key = 'SHAAN' and channel_code = 'ALL_BRANCHES'`);
    const dermacy = sql(`select offer_id from offer_overview where brand_key = 'DERMACY' limit 1`);
    sql(`select set_offer_done('${shaan}', true); select set_offer_done('${dermacy}', true);`);

    ingest(NOV(6), '2026-11-17', 'V.6');
    expect(sql(`select count(*) from offers`)).toBe('177');
    expect(sql(`select is_done || ',' || needs_update from offer_overview where offer_id = '${shaan}'`)).toBe('true,true');
    expect(sql(`select is_done || ',' || needs_update from offer_overview where offer_id = '${dermacy}'`)).toBe('true,false');
    expect(sql(`select count(*) from execution_events where event = 'alert_raised'`)).toBe('1');

    sql(`select confirm_offer_updated('${shaan}')`);
    expect(sql(`select needs_update::text from offer_overview where offer_id = '${shaan}'`)).toBe('false');

    ingest(NOV(7), '2026-11-19', 'V.7');
    const beforeV8 = snapshot();
    ingest(NOV(8), '2026-11-22', 'V.8');
    expect(sql(`select count(*) from offers where status = 'active'`)).toBe('187');
    expect(sql(`select count(*) from offers where status = 'expired_dropped'`)).toBe('16');
    expect(sql(`select count(*) from offers where status = 'cancelled'`)).toBe('0');
    expect(sql(`select count(*) from sheet_versions`)).toBe('4');
    expect(sql(`select is_done::text from offer_overview where offer_id = '${dermacy}'`)).toBe('true');

    // Uploading the same file twice is refused.
    expect(() => ingest(NOV(8), '2026-11-22', 'V.8')).toThrow();

    // Deleting needs a signed-in user.
    const v8 = sql(`select id from sheet_versions where label = 'V.8'`);
    const v7 = sql(`select id from sheet_versions where label = 'V.7'`);
    expect(() => sql(`select delete_latest_version('${v8}')`)).toThrow(/Not signed in/);
    sql(`create or replace function auth.uid() returns uuid language sql as $$ select '00000000-0000-0000-0000-000000000001'::uuid $$`);

    // Only the newest version can be deleted.
    expect(() => sql(`select delete_latest_version('${v7}')`)).toThrow(/newest version/);

    // Deleting V.8 puts every offer back exactly as V.7 left it.
    sql(`select delete_latest_version('${v8}')`);
    expect(snapshot()).toBe(beforeV8);
    expect(sql(`select count(*) from sheet_versions`)).toBe('3');
    expect(sql(`select count(*) from offer_revisions r left join sheet_versions v on v.id = r.version_id where v.id is null`)).toBe('0');

    // V.8 can be uploaded again afterwards and gives the same result.
    ingest(NOV(8), '2026-11-22', 'V.8');
    expect(sql(`select count(*) from offers where status = 'expired_dropped'`)).toBe('16');

    // Deleting the month removes everything for it.
    const camp = sql(`select id from campaigns where month = '2026-11-01'`);
    sql(`select delete_campaign('${camp}')`);
    for (const t of ['campaigns', 'sheet_versions', 'offers', 'offer_revisions', 'diff_items', 'shopify_execution', 'execution_events']) {
      expect(sql(`select count(*) from ${t}`)).toBe('0');
    }
    sql(`create or replace function auth.uid() returns uuid language sql as $$ select null::uuid $$`);
  });
});

/** Everything that defines the visible state of offers and Shopify ticks. */
function snapshot(): string {
  return sql(`select md5(coalesce(string_agg(x, '|' order by x), '')) from (
    select concat_ws(',', o.id, o.status, o.current_revision_id, o.last_version_id, o.status_changed_version_id,
                     o.brand, o.scope, o.identity_key, o.channel_code, s.is_done, s.done_revision_id) x
    from offers o left join shopify_execution s on s.offer_id = o.id
    union all select concat_ws(',', 'ev', offer_id, event, payload::text) from execution_events
  ) t`);
}
