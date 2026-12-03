import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, Printer } from 'lucide-react';
import { PageHeader } from '../components/Layout';
import { OfferTable } from '../components/OfferTable';
import { Card, Empty, ErrorBox, Spinner, Stat, Tabs } from '../components/ui';
import { listOffers, listVersions } from '../data/api';
import type { OfferRow } from '../data/types';
import { CHANGE_LABELS } from '../domain/diff';
import { fmtDate, fmtDateTime, fmtMonth, fmtRange } from '../lib/dates';
import { downloadXlsx } from '../lib/files';
import { monthStats } from '../lib/filters';
import { useMonth } from '../lib/month';
import { displayCase } from '../lib/text';

export function shopifyStatusText(o: OfferRow): string {
  if (o.needs_update) return o.status === 'cancelled' ? 'Cancelled after setup: switch off' : 'Modified after setup: update needed';
  if (o.status === 'cancelled') return 'Cancelled';
  if (o.status === 'expired_dropped') return 'Expired & dropped';
  if (!o.needs_shopify) return 'Not on Shopify';
  return o.is_done ? 'Applied (done)' : 'Not applied (pending)';
}

export function offersToSheetRows(rows: OfferRow[]) {
  return rows.map((o) => ({
    Brand: displayCase(o.brand_key),
    Description: o.description,
    Mechanic: o.mechanic_label,
    'Sheet value': o.mechanic_raw,
    Start: o.start_date ?? '',
    End: o.end_date ?? '',
    Channel: o.channel_label,
    'Needs Shopify': o.needs_shopify ? 'Yes' : 'No',
    'Shopify status': shopifyStatusText(o),
    'Done at': o.done_at ? fmtDateTime(o.done_at) : '',
    'Shopify note': o.shopify_note ?? '',
    'Latest change': o.last_change ? CHANGE_LABELS[o.last_change] : '',
    'SKU conditions': o.excluded_lists ? `${o.excluded_sku_count} excluded` : o.included_lists ? `${o.included_sku_count} included only` : '',
    Terms: o.terms,
    Notes: o.notes,
    'Row problems': (o.flags ?? []).filter((f) => f.severity !== 'info').map((f) => f.message).join(' | '),
  }));
}

type RTab = 'done' | 'pending' | 'needs_update' | 'cancelled' | 'in_store';

export function Report() {
  const { month, campaign } = useMonth();
  const q = useQuery({ queryKey: ['offers', campaign?.id], queryFn: () => listOffers(campaign!.id), enabled: Boolean(campaign) });
  const vq = useQuery({ queryKey: ['versions', campaign?.id], queryFn: () => listVersions(campaign!.id), enabled: Boolean(campaign) });
  const [tab, setTab] = useState<RTab>('pending');
  const rows = q.data ?? [];
  const s = monthStats(rows);
  const lists = useMemo(() => {
    const shop = rows.filter((o) => o.status === 'active' && o.needs_shopify);
    return {
      done: shop.filter((o) => o.is_done && !o.needs_update),
      pending: shop.filter((o) => !o.is_done),
      needs_update: rows.filter((o) => o.needs_update),
      cancelled: rows.filter((o) => o.status === 'cancelled'),
      in_store: rows.filter((o) => o.status === 'active' && !o.needs_shopify),
    };
  }, [rows]);
  const latest = vq.data?.at(-1);

  if (!campaign) return <><PageHeader title="Monthly report" /><Empty title={`No sheet uploaded for ${fmtMonth(month)}.`} /></>;

  const exportAll = () => {
    downloadXlsx([
      {
        name: 'Summary',
        rows: [
          { Metric: 'Month', Value: fmtMonth(month) },
          { Metric: 'Latest sheet version', Value: latest ? `${latest.label} (issued ${latest.issued_on})` : '' },
          { Metric: 'Active offers', Value: s.total },
          { Metric: 'Offers needing Shopify setup', Value: s.shopify },
          { Metric: 'Applied on Shopify (done)', Value: s.done },
          { Metric: 'Not applied (pending)', Value: s.pending },
          { Metric: 'Modified / needs update', Value: s.needsUpdate },
          { Metric: 'Cancelled', Value: s.cancelled },
          { Metric: 'Expired & dropped from later versions', Value: s.expired },
          { Metric: 'In-store only (no Shopify action)', Value: s.inStoreOnly },
          { Metric: 'Generated', Value: fmtDateTime(new Date().toISOString()) },
        ],
      },
      { name: 'Applied (done)', rows: offersToSheetRows(lists.done) },
      { name: 'Not applied (pending)', rows: offersToSheetRows(lists.pending) },
      { name: 'Needs update', rows: offersToSheetRows(lists.needs_update) },
      { name: 'Cancelled', rows: offersToSheetRows(lists.cancelled) },
      { name: 'In-store only', rows: offersToSheetRows(lists.in_store) },
      { name: 'All offers', rows: offersToSheetRows(rows) },
    ], `Bloom Shopify execution report ${month}.xlsx`);
  };

  return (
    <>
      <PageHeader
        title="Monthly execution report"
        subtitle={`${fmtMonth(month)}${latest ? ` · based on ${latest.label}, issued ${fmtDate(latest.issued_on)}` : ''}`}
        actions={
          <>
            <button className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium shadow-sm hover:bg-slate-50" onClick={() => window.print()}><Printer className="h-4 w-4" />Print / PDF</button>
            <button className="inline-flex items-center gap-1.5 rounded-lg bg-bloom-600 px-3.5 py-2 text-sm font-medium text-white shadow-sm hover:bg-bloom-700" onClick={exportAll}><Download className="h-4 w-4" />Export Excel</button>
          </>
        }
      />
      {q.isLoading ? <Spinner /> : q.error ? <ErrorBox error={q.error} /> : (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <Stat label="Total offers" value={s.total} hint={`${s.shopify} need Shopify`} />
            <Stat label="Applied (done)" value={s.done} tone="green" hint={s.shopify ? `${Math.round((s.done / s.shopify) * 100)}% of Shopify offers` : undefined} onClick={() => setTab('done')} active={tab === 'done'} />
            <Stat label="Not applied" value={s.pending} tone="amber" onClick={() => setTab('pending')} active={tab === 'pending'} />
            <Stat label="Needs update" value={s.needsUpdate} tone="crimson" onClick={() => setTab('needs_update')} active={tab === 'needs_update'} />
            <Stat label="Cancelled" value={s.cancelled} tone="red" onClick={() => setTab('cancelled')} active={tab === 'cancelled'} />
            <Stat label="In-store only" value={s.inStoreOnly} hint="No Shopify action" onClick={() => setTab('in_store')} active={tab === 'in_store'} />
          </div>
          {s.shopify > 0 && (
            <div className="print-block mb-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="mb-1 flex justify-between text-xs text-slate-500"><span>Shopify completion</span><span>{s.done} of {s.shopify}</span></div>
              <div className="flex h-3 overflow-hidden rounded-full bg-slate-100">
                <div className="bg-emerald-500" style={{ width: `${(s.done / s.shopify) * 100}%` }} />
                <div className="bg-bloom-600" style={{ width: `${(Math.min(s.needsUpdate, s.shopify) / s.shopify) * 100}%` }} />
              </div>
              <div className="mt-1 flex gap-4 text-xs text-slate-500"><span>■ <span className="text-emerald-600">done</span></span><span>■ <span className="text-bloom-600">needs update</span></span><span>■ pending</span></div>
            </div>
          )}
          <Card padded={false}>
            <div className="no-print px-4 pt-2">
              <Tabs<RTab> value={tab} onChange={setTab} tabs={[
                { id: 'pending', label: 'Not applied', count: lists.pending.length },
                { id: 'done', label: 'Applied', count: lists.done.length },
                { id: 'needs_update', label: 'Needs update', count: lists.needs_update.length },
                { id: 'cancelled', label: 'Cancelled', count: lists.cancelled.length },
                { id: 'in_store', label: 'In-store only', count: lists.in_store.length },
              ]} />
            </div>
            {lists[tab].length ? <OfferTable rows={lists[tab]} /> : <div className="p-6"><Empty title="Nothing in this list." /></div>}
          </Card>
          <PrintAppendix lists={lists} />
        </>
      )}
    </>
  );
}

/** Printed version shows every list, not only the selected tab. */
function PrintAppendix({ lists }: { lists: Record<RTab, OfferRow[]> }) {
  const titles: Record<RTab, string> = { pending: 'Not applied (pending)', done: 'Applied (done)', needs_update: 'Needs update', cancelled: 'Cancelled', in_store: 'In-store only' };
  return (
    <div className="hidden print:block">
      {(Object.keys(titles) as RTab[]).map((k) => (
        <div key={k} className="mt-6">
          <h2 className="mb-2 text-lg font-semibold">{titles[k]} ({lists[k].length})</h2>
          <table className="w-full text-xs">
            <tbody>
              {lists[k].map((o) => (
                <tr key={o.offer_id} className="border-b">
                  <td className="py-1 pr-2">{displayCase(o.description)}</td>
                  <td className="py-1 pr-2">{o.mechanic_label}</td>
                  <td className="py-1 pr-2">{fmtRange(o.start_date, o.end_date)}</td>
                  <td className="py-1">{o.channel_label}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
    </div>
  );
}
