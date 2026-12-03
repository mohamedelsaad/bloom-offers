import { CHANNEL_GROUP_COLORS } from '../config/channels';
import type { OfferRow } from '../data/types';
import { daysBetween, fmtRange, monthEnd, monthStart } from '../lib/dates';
import { useOfferDrawer } from './OfferDrawer';

/** Horizontal month timeline with one bar per wave, stacked by channel. */
export function BrandTimeline({ month, rows }: { month: string; rows: OfferRow[] }) {
  const { open } = useOfferDrawer();
  const ms = monthStart(month);
  const me = monthEnd(month);
  const total = daysBetween(ms, me) + 1;
  const lanes = new Map<string, OfferRow[]>();
  rows.filter((r) => r.start_date && r.end_date).forEach((r) => lanes.set(r.channel_label, [...(lanes.get(r.channel_label) ?? []), r]));
  const pos = (d: string) => Math.max(0, Math.min(total, daysBetween(ms, d)));
  return (
    <div className="space-y-1">
      {[...lanes.entries()].map(([lane, waves]) => (
        <div key={lane} className="flex items-center gap-2">
          <div className="w-36 shrink-0 truncate text-[11px] text-slate-500">{lane}</div>
          <div className="relative h-5 flex-1 rounded bg-slate-100">
            {[7, 14, 21, 28].filter((d) => d < total).map((d) => (
              <div key={d} className="absolute top-0 h-full border-l border-white" style={{ left: `${(d / total) * 100}%` }} />
            ))}
            {waves.map((w) => {
              const left = pos(w.start_date!);
              const right = pos(w.end_date!) + 1;
              if (right <= 0 || left >= total) return null;
              const c = CHANNEL_GROUP_COLORS[w.channel_group];
              const cancelled = w.status !== 'active';
              return (
                <button
                  key={w.offer_id}
                  onClick={() => open(w.offer_id)}
                  title={`${w.mechanic_label} · ${fmtRange(w.start_date, w.end_date)}${cancelled ? ' · ' + w.status : ''}`}
                  className="absolute top-0.5 h-4 overflow-hidden rounded px-1 text-left text-[10px] font-medium leading-4 hover:z-10 hover:ring-2 hover:ring-bloom-400"
                  style={{
                    left: `${(left / total) * 100}%`,
                    width: `${(Math.max(1, Math.min(total, right) - left) / total) * 100}%`,
                    background: cancelled ? 'repeating-linear-gradient(45deg,#fee2e2,#fee2e2 4px,#fff 4px,#fff 8px)' : c.bg,
                    color: c.text,
                    boxShadow: `inset 0 0 0 1px ${w.needs_update ? '#b22025' : c.border}`,
                  }}
                >
                  {w.is_done ? '✓ ' : ''}{w.mechanic_label}
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

/** Same-channel waves of one brand whose dates overlap (tiers with identical dates are ignored). */
export function findOverlaps(rows: OfferRow[]): [OfferRow, OfferRow][] {
  const live = rows.filter((r) => r.status === 'active' && r.start_date && r.end_date);
  const out: [OfferRow, OfferRow][] = [];
  for (let i = 0; i < live.length; i++) {
    for (let j = i + 1; j < live.length; j++) {
      const a = live[i];
      const b = live[j];
      if (a.channel_code !== b.channel_code || a.scope_key !== b.scope_key) continue;
      if (a.start_date === b.start_date && a.end_date === b.end_date) continue;
      if (a.start_date! <= b.end_date! && b.start_date! <= a.end_date!) out.push([a, b]);
    }
  }
  return out;
}
