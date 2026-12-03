import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, ChevronRight, Download, Layers, Rows3 } from 'lucide-react';
import { BrandTimeline, findOverlaps } from '../components/BrandTimeline';
import { FilterBar } from '../components/FilterBar';
import { PageHeader } from '../components/Layout';
import { OfferTable } from '../components/OfferTable';
import { Badge, Button, Empty, ErrorBox, Spinner } from '../components/ui';
import { listOffers } from '../data/api';
import type { OfferRow } from '../data/types';
import { fmtMonth } from '../lib/dates';
import { downloadXlsx } from '../lib/files';
import { applyFilters, DEFAULT_FILTERS, type OfferFilters } from '../lib/filters';
import { useMonth } from '../lib/month';
import { displayCase } from '../lib/text';
import { offersToSheetRows } from './Report';

const FILTER_KEY = 'bloom.offerFilters';

function loadFilters(): OfferFilters {
  try {
    return { ...DEFAULT_FILTERS, ...JSON.parse(sessionStorage.getItem(FILTER_KEY) ?? '{}') };
  } catch {
    return DEFAULT_FILTERS;
  }
}

export function Offers() {
  const { month, campaign, loading } = useMonth();
  const [filters, setFiltersState] = useState<OfferFilters>(loadFilters);
  const [view, setView] = useState<'brand' | 'table'>('brand');
  const setFilters = (f: OfferFilters) => {
    setFiltersState(f);
    try {
      sessionStorage.setItem(FILTER_KEY, JSON.stringify(f));
    } catch {
      /* ignore */
    }
  };
  const q = useQuery({ queryKey: ['offers', campaign?.id], queryFn: () => listOffers(campaign!.id), enabled: Boolean(campaign) });
  const rows = useMemo(() => applyFilters(q.data ?? [], filters), [q.data, filters]);

  if (loading) return <Spinner />;
  if (!campaign) {
    return (
      <>
        <PageHeader title="Offers" subtitle={fmtMonth(month)} />
        <Empty title={`No promo sheet uploaded for ${fmtMonth(month)} yet.`}>
          <Link to="/upload" className="font-medium text-bloom-700 hover:underline">Upload the first version</Link>
        </Empty>
      </>
    );
  }

  return (
    <>
      <PageHeader
        title="Offers"
        subtitle={`${fmtMonth(month)}${campaign.title ? ` · ${campaign.title}` : ''} · ${rows.length} shown of ${q.data?.length ?? 0}`}
        actions={
          <>
            <div className="flex rounded-lg border border-slate-300 bg-white p-0.5">
              <Button size="sm" variant={view === 'brand' ? 'primary' : 'ghost'} onClick={() => setView('brand')}><Layers className="h-4 w-4" />By brand</Button>
              <Button size="sm" variant={view === 'table' ? 'primary' : 'ghost'} onClick={() => setView('table')}><Rows3 className="h-4 w-4" />Table</Button>
            </div>
            <Button size="sm" onClick={() => downloadXlsx([{ name: 'Offers', rows: offersToSheetRows(rows) }], `bloom-offers-${month}.xlsx`)}>
              <Download className="h-4 w-4" />Export
            </Button>
          </>
        }
      />
      <FilterBar value={filters} onChange={setFilters} />
      {q.isLoading ? <Spinner /> : q.error ? <ErrorBox error={q.error} /> : rows.length === 0 ? (
        <Empty title="No offers match these filters." />
      ) : view === 'table' ? (
        <div className="rounded-xl border border-slate-200 bg-white shadow-sm"><OfferTable rows={rows} /></div>
      ) : (
        <BrandGroups rows={rows} all={q.data ?? []} month={month} />
      )}
    </>
  );
}

function BrandGroups({ rows, all, month }: { rows: OfferRow[]; all: OfferRow[]; month: string }) {
  const groups = useMemo(() => {
    const m = new Map<string, OfferRow[]>();
    rows.forEach((r) => m.set(r.brand_key, [...(m.get(r.brand_key) ?? []), r]));
    return [...m.entries()].sort((a, b) => {
      const ua = a[1].some((r) => r.needs_update) ? 0 : 1;
      const ub = b[1].some((r) => r.needs_update) ? 0 : 1;
      return ua - ub || a[0].localeCompare(b[0]);
    });
  }, [rows]);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const toggle = (k: string) => setCollapsed((s) => {
    const n = new Set(s);
    if (n.has(k)) n.delete(k);
    else n.add(k);
    return n;
  });
  return (
    <div className="space-y-3">
      {groups.map(([brand, waves]) => {
        const sorted = [...waves].sort((a, b) => (a.start_date ?? '').localeCompare(b.start_date ?? '') || a.channel_label.localeCompare(b.channel_label));
        const allWaves = all.filter((r) => r.brand_key === brand);
        const overlaps = findOverlaps(allWaves);
        const done = waves.filter((w) => w.is_done).length;
        const shop = waves.filter((w) => w.needs_shopify && w.status === 'active').length;
        const isOpen = !collapsed.has(brand);
        return (
          <section key={brand} className="rounded-xl border border-slate-200 bg-white shadow-sm">
            <header className="flex cursor-pointer flex-wrap items-center gap-2 px-4 py-3" onClick={() => toggle(brand)}>
              {isOpen ? <ChevronDown className="h-4 w-4 text-slate-400" /> : <ChevronRight className="h-4 w-4 text-slate-400" />}
              <h2 className="font-semibold" dir="auto">{displayCase(brand)}</h2>
              <span className="text-xs text-slate-500">{waves.length} offer{waves.length > 1 ? 's' : ''}</span>
              {shop > 0 && <Badge tone={done >= shop ? 'green' : 'gray'}>{Math.min(done, shop)}/{shop} on Shopify</Badge>}
              {waves.some((w) => w.needs_update) && <Badge tone="crimson">⚠️ Action required</Badge>}
              {overlaps.length > 0 && <Badge tone="amber" title={overlaps.map(([a, b]) => `${a.mechanic_label} overlaps ${b.mechanic_label}`).join('\n')}>Overlapping waves</Badge>}
              {waves.some((w) => w.last_change === 'added') && <Badge tone="green">New in latest version</Badge>}
            </header>
            {isOpen && (
              <div className="border-t border-slate-100">
                <div className="px-4 py-3"><BrandTimeline month={month} rows={allWaves} /></div>
                <OfferTable rows={sorted} showBrand={new Set(sorted.map((s) => s.description)).size > 1} />
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
