import { AlertTriangle, Ban, Bell, CheckCircle2, Circle, ShieldCheck } from 'lucide-react';
import { CHANNEL_GROUP_COLORS } from '../config/channels';
import { CHANGE_LABELS } from '../domain/diff';
import type { ChangeType, FieldChange, Flag } from '../domain/types';
import type { OfferRow } from '../data/types';
import { Badge, type Tone } from './ui';

export function ChannelBadge({ o }: { o: Pick<OfferRow, 'channel_group' | 'channel_label' | 'needs_shopify'> }) {
  const c = CHANNEL_GROUP_COLORS[o.channel_group];
  return (
    <span
      className="inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium"
      style={{ background: c.bg, color: c.text, boxShadow: `inset 0 0 0 1px ${c.border}33` }}
      title={o.needs_shopify ? 'Needs Shopify setup' : 'Not on Shopify'}
    >
      <span className="h-1.5 w-1.5 rounded-full" style={{ background: c.border }} />
      {o.channel_label}
    </span>
  );
}

const CHANGE_TONES: Record<ChangeType, Tone> = {
  added: 'green',
  modified: 'amber',
  unchanged: 'gray',
  reinstated: 'blue',
  cancelled: 'red',
  expired_dropped: 'gray',
};

export function ChangeBadge({ type }: { type: ChangeType | null }) {
  if (!type || type === 'unchanged') return null;
  return <Badge tone={CHANGE_TONES[type]}>{type === 'added' ? 'New' : CHANGE_LABELS[type]}</Badge>;
}

export function StatusBadge({ o }: { o: OfferRow }) {
  if (o.status === 'cancelled') return <Badge tone="red"><Ban className="h-3 w-3" />Cancelled</Badge>;
  if (o.status === 'expired_dropped') return <Badge tone="gray">Expired & dropped</Badge>;
  return null;
}

export function AlertBadge({ o, compact }: { o: OfferRow; compact?: boolean }) {
  if (!o.needs_update) return null;
  return (
    <Badge tone="crimson" title="This offer changed in the sheet after you set it up on Shopify">
      <AlertTriangle className="h-3 w-3" />
      {compact ? 'Action required' : 'MODIFIED AFTER SHOPIFY SETUP — ACTION REQUIRED'}
    </Badge>
  );
}

export function SkuBadge({ o, onClick }: { o: OfferRow; onClick?: () => void }) {
  if (o.excluded_lists > 0) {
    return <Badge tone="red" onClick={onClick} title="Excluded SKUs apply">🚫 {o.excluded_sku_count} Excluded SKUs</Badge>;
  }
  if (o.included_lists > 0) {
    return <Badge tone="green" onClick={onClick} title="Only the included SKUs get this offer">✅ {o.included_sku_count} Included SKUs only</Badge>;
  }
  return null;
}

export function ReminderBadge({ o }: { o: OfferRow }) {
  if (!o.active_reminders) return null;
  return (
    <span title={`${o.active_reminders} email reminder(s)`} className="text-amber-600">
      <Bell className="h-3.5 w-3.5" />
    </span>
  );
}

export function ShopifyState({ o }: { o: OfferRow }) {
  if (!o.needs_shopify) return <span className="text-xs text-slate-400">Not on Shopify</span>;
  if (o.needs_update) return <span className="inline-flex items-center gap-1 text-xs font-medium text-bloom-700"><AlertTriangle className="h-3.5 w-3.5" />Update needed</span>;
  if (o.is_done) return <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700"><CheckCircle2 className="h-3.5 w-3.5" />Live</span>;
  return <span className="inline-flex items-center gap-1 text-xs text-slate-500"><Circle className="h-3.5 w-3.5" />Pending</span>;
}

export function FlagList({ flags, includeInfo = true }: { flags: Flag[]; includeInfo?: boolean }) {
  const list = (flags ?? []).filter((f) => includeInfo || f.severity !== 'info');
  if (!list.length) return null;
  return (
    <ul className="space-y-1">
      {list.map((f, i) => (
        <li key={i} className={f.severity === 'error' ? 'text-red-700' : f.severity === 'warn' ? 'text-amber-700' : 'text-slate-500'}>
          <span className="text-xs">{f.severity === 'error' ? '⛔' : f.severity === 'warn' ? '⚠️' : 'ℹ️'} {f.message}</span>
        </li>
      ))}
    </ul>
  );
}

export function FlagIcon({ flags }: { flags: Flag[] }) {
  const bad = (flags ?? []).filter((f) => f.severity !== 'info');
  if (!bad.length) return null;
  const err = bad.some((f) => f.severity === 'error');
  return (
    <span title={bad.map((f) => f.message).join('\n')} className={err ? 'text-red-600' : 'text-amber-500'}>
      <AlertTriangle className="h-4 w-4" />
    </span>
  );
}

export function FieldChanges({ changes, onlyCritical }: { changes: FieldChange[]; onlyCritical?: boolean }) {
  const list = (changes ?? []).filter((c) => !onlyCritical || c.critical);
  if (!list.length) return null;
  return (
    <ul className="space-y-1 text-sm">
      {list.map((c, i) => (
        <li key={i} className="flex flex-wrap items-baseline gap-1">
          <span className={c.critical ? 'font-medium text-slate-800' : 'text-slate-500'}>{c.label}:</span>
          <span className="rounded bg-red-50 px-1 text-red-700 line-through decoration-red-300" dir="auto">{c.old}</span>
          <span className="text-slate-400">→</span>
          <span className="rounded bg-emerald-50 px-1 font-medium text-emerald-800" dir="auto">{c.new}</span>
        </li>
      ))}
    </ul>
  );
}

export function SecureNote() {
  return (
    <p className="flex items-center gap-1 text-xs text-slate-400">
      <ShieldCheck className="h-3.5 w-3.5" /> Only signed-in Bloom users can see this data.
    </p>
  );
}
