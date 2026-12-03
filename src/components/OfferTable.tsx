import clsx from 'clsx';
import type { OfferRow } from '../data/types';
import { fmtRange } from '../lib/dates';
import { displayCase, meaningfulNote } from '../lib/text';
import { AlertBadge, ChangeBadge, ChannelBadge, FieldChanges, FlagIcon, ReminderBadge, ShopifyState, SkuBadge, StatusBadge } from './badges';
import { DoneToggle } from './DoneToggle';
import { useOfferDrawer } from './OfferDrawer';

export function OfferTable({ rows, showBrand = true }: { rows: OfferRow[]; showBrand?: boolean }) {
  const { open } = useOfferDrawer();
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[1000px] border-separate border-spacing-0">
        <thead>
          <tr>
            <th className="th w-10" title="Done on Shopify">✔</th>
            {showBrand && <th className="th">Offer</th>}
            <th className="th">Mechanic</th>
            <th className="th">Notes</th>
            <th className="th">Dates</th>
            <th className="th">Channel</th>
            <th className="th">Shopify</th>
            <th className="th">Changes & conditions</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((o) => (
            <tr
              key={o.offer_id}
              onClick={() => open(o.offer_id)}
              className={clsx(
                'cursor-pointer hover:bg-slate-50',
                o.needs_update && 'bg-bloom-50/60',
                o.status !== 'active' && 'text-slate-400',
              )}
            >
              <td className="td"><DoneToggle o={o} size="sm" /></td>
              {showBrand && (
                <td className="td max-w-[320px]">
                  <div className={clsx('font-medium', o.status === 'cancelled' && 'line-through')} dir="auto">{displayCase(o.description)}</div>
                </td>
              )}
              <td className="td max-w-[260px]">
                <div className="flex items-start gap-1.5">
                  <span className="line-clamp-2 whitespace-pre-line" dir="auto">{o.mechanic_label}</span>
                  <FlagIcon flags={o.flags} />
                </div>
              </td>
              <td className="td max-w-[240px]" data-testid="offer-notes">
                {meaningfulNote(o.notes) && (
                  <span className="line-clamp-2 text-xs text-slate-600" dir="auto" title={meaningfulNote(o.notes)}>{meaningfulNote(o.notes)}</span>
                )}
              </td>
              <td className="td whitespace-nowrap tabular-nums">{fmtRange(o.start_date, o.end_date)}</td>
              <td className="td"><ChannelBadge o={o} /></td>
              <td className="td"><ShopifyState o={o} /></td>
              <td className="td">
                <div className="flex flex-wrap items-center gap-1">
                  <AlertBadge o={o} compact />
                  <StatusBadge o={o} />
                  <ChangeBadge type={o.last_change} />
                  <SkuBadge o={o} />
                  <ReminderBadge o={o} />
                </div>
                {o.last_change === 'modified' && o.last_field_changes && (
                  <div className="mt-1 text-xs"><FieldChanges changes={o.last_field_changes} onlyCritical /></div>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
