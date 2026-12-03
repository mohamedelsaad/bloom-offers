import clsx from 'clsx';
import { Search } from 'lucide-react';
import { CHANNEL_GROUP_LABELS, type ChannelGroup } from '../config/channels';
import type { OfferFilters, QuickFilter, StatusFilter } from '../lib/filters';

const QUICK: { id: QuickFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'active_today', label: 'Active today' },
  { id: 'starting_tomorrow', label: 'Starting tomorrow' },
  { id: 'ending_soon', label: 'Ending soon' },
  { id: 'needs_action', label: 'Needs Shopify action' },
  { id: 'needs_update', label: '⚠️ Changed after setup' },
  { id: 'custom', label: 'Date range' },
];

const STATUS: { id: StatusFilter; label: string }[] = [
  { id: 'all', label: 'Any status' },
  { id: 'done', label: 'Done on Shopify' },
  { id: 'pending', label: 'Not applied (pending)' },
  { id: 'needs_update', label: 'Modified / needs update' },
  { id: 'cancelled', label: 'Cancelled' },
  { id: 'expired', label: 'Expired & dropped' },
  { id: 'flagged', label: 'Rows with problems' },
];

export function FilterBar({ value, onChange }: { value: OfferFilters; onChange: (f: OfferFilters) => void }) {
  const set = <K extends keyof OfferFilters>(k: K, v: OfferFilters[K]) => onChange({ ...value, [k]: v });
  return (
    <div className="no-print mb-4 space-y-3 rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
      <div className="flex flex-wrap gap-1.5">
        {QUICK.map((q) => (
          <button
            key={q.id}
            onClick={() => set('quick', q.id)}
            className={clsx(
              'rounded-full px-3 py-1 text-xs font-medium ring-1 ring-inset',
              value.quick === q.id ? 'bg-bloom-600 text-white ring-bloom-600' : 'bg-white text-slate-600 ring-slate-300 hover:bg-slate-50',
            )}
          >
            {q.label}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input className="input pl-9" placeholder="Search brand, mechanic, notes…" value={value.search} onChange={(e) => set('search', e.target.value)} dir="auto" />
        </div>
        <select className="input w-auto" value={value.channel} onChange={(e) => set('channel', e.target.value as 'all' | ChannelGroup)}>
          <option value="all">All channels</option>
          {(Object.keys(CHANNEL_GROUP_LABELS) as ChannelGroup[]).map((g) => <option key={g} value={g}>{CHANNEL_GROUP_LABELS[g]}</option>)}
        </select>
        <select className="input w-auto" value={value.status} onChange={(e) => set('status', e.target.value as StatusFilter)}>
          {STATUS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
        </select>
        <label className="flex items-center gap-1.5 text-sm text-slate-600">
          <input type="checkbox" className="h-4 w-4 accent-bloom-600" checked={value.shopifyOnly} onChange={(e) => set('shopifyOnly', e.target.checked)} />
          Shopify offers only
        </label>
        <label className="flex items-center gap-1.5 text-sm text-slate-600">
          <input type="checkbox" className="h-4 w-4 accent-bloom-600" checked={value.showRemoved} onChange={(e) => set('showRemoved', e.target.checked)} />
          Show cancelled / expired
        </label>
      </div>
      {value.quick === 'custom' && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-slate-500">Running between</span>
          <input type="date" className="input w-auto" value={value.from} onChange={(e) => set('from', e.target.value)} />
          <span className="text-slate-500">and</span>
          <input type="date" className="input w-auto" value={value.to} onChange={(e) => set('to', e.target.value)} />
        </div>
      )}
    </div>
  );
}
