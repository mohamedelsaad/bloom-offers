import { useMemo, useRef, useState } from 'react';
import FullCalendar from '@fullcalendar/react';
import dayGridPlugin from '@fullcalendar/daygrid';
import listPlugin from '@fullcalendar/list';
import interactionPlugin from '@fullcalendar/interaction';
import type { DatesSetArg, EventContentArg, EventInput } from '@fullcalendar/core';
import { useQuery } from '@tanstack/react-query';
import { CHANNEL_GROUP_COLORS, CHANNEL_GROUP_LABELS, type ChannelGroup } from '../config/channels';
import { PageHeader } from '../components/Layout';
import { useOfferDrawer } from '../components/OfferDrawer';
import { ErrorBox } from '../components/ui';
import { listOffersInRange } from '../data/api';
import type { OfferRow } from '../data/types';
import { addDays, todayISO } from '../lib/dates';
import { needsShopifyAction } from '../lib/filters';
import { useMonth } from '../lib/month';
import { displayCase } from '../lib/text';

export function CalendarPage() {
  const { month } = useMonth();
  const { open } = useOfferDrawer();
  const ref = useRef<FullCalendar>(null);
  const [range, setRange] = useState<{ start: string; end: string } | null>(null);
  const [channel, setChannel] = useState<'all' | ChannelGroup>('all');
  const [shopifyOnly, setShopifyOnly] = useState(false);
  const [showRemoved, setShowRemoved] = useState(false);
  const [actionOnly, setActionOnly] = useState(false);

  const q = useQuery({
    queryKey: ['calendar', range?.start, range?.end],
    queryFn: () => listOffersInRange(range!.start, range!.end),
    enabled: Boolean(range),
  });

  const events: EventInput[] = useMemo(() => {
    return (q.data ?? [])
      .filter((o) => o.start_date && o.end_date)
      .filter((o) => channel === 'all' || o.channel_group === channel)
      .filter((o) => !shopifyOnly || o.needs_shopify)
      .filter((o) => showRemoved || o.status === 'active' || o.needs_update)
      .filter((o) => !actionOnly || needsShopifyAction(o))
      .map((o) => {
        const c = CHANNEL_GROUP_COLORS[o.channel_group];
        return {
          id: o.offer_id,
          title: displayCase(o.description),
          start: o.start_date!,
          end: addDays(o.end_date!, 1), // FullCalendar end is exclusive
          allDay: true,
          backgroundColor: o.status !== 'active' ? '#f1f5f9' : c.bg,
          borderColor: o.needs_update ? '#b22025' : c.border,
          textColor: c.text,
          extendedProps: { o },
        };
      });
  }, [q.data, channel, shopifyOnly, showRemoved, actionOnly]);

  const onDates = (arg: DatesSetArg) => {
    setRange({ start: arg.startStr.slice(0, 10), end: addDays(arg.endStr.slice(0, 10), -1) });
  };

  return (
    <>
      <PageHeader
        title="Calendar"
        subtitle="All promotions across months. Click a bar for details, Done on Shopify and reminders."
        actions={
          <>
            <select className="input w-auto" value={channel} onChange={(e) => setChannel(e.target.value as 'all' | ChannelGroup)}>
              <option value="all">All channels</option>
              {(Object.keys(CHANNEL_GROUP_LABELS) as ChannelGroup[]).map((g) => <option key={g} value={g}>{CHANNEL_GROUP_LABELS[g]}</option>)}
            </select>
            <label className="flex items-center gap-1.5 text-sm"><input type="checkbox" className="h-4 w-4 accent-bloom-600" checked={shopifyOnly} onChange={(e) => setShopifyOnly(e.target.checked)} />Shopify only</label>
            <label className="flex items-center gap-1.5 text-sm"><input type="checkbox" className="h-4 w-4 accent-bloom-600" checked={actionOnly} onChange={(e) => setActionOnly(e.target.checked)} />Needs action</label>
            <label className="flex items-center gap-1.5 text-sm"><input type="checkbox" className="h-4 w-4 accent-bloom-600" checked={showRemoved} onChange={(e) => setShowRemoved(e.target.checked)} />Cancelled / expired</label>
          </>
        }
      />
      <Legend />
      {q.error && <ErrorBox error={q.error} />}
      <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
        <FullCalendar
          ref={ref}
          plugins={[dayGridPlugin, listPlugin, interactionPlugin]}
          initialView="dayGridMonth"
          initialDate={todayISO().startsWith(month) ? todayISO() : `${month}-01`}
          headerToolbar={{ left: 'prev,next today', center: 'title', right: 'dayGridMonth,dayGridWeek,listMonth' }}
          buttonText={{ today: 'Today', month: 'Month', week: 'Week', list: 'Agenda' }}
          firstDay={6}
          height="auto"
          dayMaxEventRows={6}
          eventDisplay="block"
          displayEventTime={false}
          events={events}
          datesSet={onDates}
          eventClick={(info) => {
            info.jsEvent.preventDefault();
            open(info.event.id);
          }}
          eventContent={(arg) => <EventChip arg={arg} />}
          eventOrder={(a: unknown, b: unknown) => {
            const oa = (a as { extendedProps: { o: OfferRow } }).extendedProps.o;
            const ob = (b as { extendedProps: { o: OfferRow } }).extendedProps.o;
            return Number(ob.needs_update) - Number(oa.needs_update) || oa.brand_key.localeCompare(ob.brand_key);
          }}
          noEventsContent="No promotions in this period."
        />
      </div>
    </>
  );
}

function EventChip({ arg }: { arg: EventContentArg }) {
  const o = arg.event.extendedProps.o as OfferRow;
  const isList = arg.view.type.startsWith('list');
  const status = o.needs_update ? '⚠️' : !o.needs_shopify ? '' : o.is_done ? '✓' : '○';
  const sku = o.excluded_lists > 0 ? '🚫' : o.included_lists > 0 ? '✅' : '';
  if (isList) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium" dir="auto">{status} {arg.event.title}</span>
        <span className="text-slate-500">{o.mechanic_label}</span>
        <span className="rounded px-1.5 text-xs" style={{ background: CHANNEL_GROUP_COLORS[o.channel_group].bg, color: CHANNEL_GROUP_COLORS[o.channel_group].text }}>{o.channel_label}</span>
        {sku && <span className="text-xs">{sku} SKU conditions</span>}
        {o.needs_update && <span className="text-xs font-semibold text-bloom-700">Modified after Shopify setup</span>}
        {o.status !== 'active' && <span className="text-xs text-red-600">{o.status === 'cancelled' ? 'Cancelled' : 'Expired'}</span>}
      </div>
    );
  }
  return (
    <div
      className={`flex items-center gap-1 overflow-hidden px-1 text-[11px] leading-5 ${o.status === 'cancelled' ? 'line-through opacity-70' : ''}`}
      title={`${arg.event.title}\n${o.mechanic_label}\n${o.channel_label}${o.needs_update ? '\n⚠️ Modified after Shopify setup' : ''}`}
      style={{ borderLeft: `3px solid ${CHANNEL_GROUP_COLORS[o.channel_group].border}` }}
    >
      {status && <span className={o.needs_update ? 'text-bloom-700' : o.is_done ? 'text-emerald-700' : 'text-slate-400'}>{status}</span>}
      <span className="truncate font-medium" dir="auto">{arg.event.title}</span>
      <span className="truncate opacity-80">· {o.mechanic_label}</span>
      {sku && <span>{sku}</span>}
    </div>
  );
}

function Legend() {
  return (
    <div className="mb-3 flex flex-wrap items-center gap-4 text-xs text-slate-600">
      {(Object.keys(CHANNEL_GROUP_LABELS) as ChannelGroup[]).map((g) => (
        <span key={g} className="flex items-center gap-1.5">
          <span className="h-3 w-5 rounded" style={{ background: CHANNEL_GROUP_COLORS[g].bg, boxShadow: `inset 3px 0 0 ${CHANNEL_GROUP_COLORS[g].border}` }} />
          {CHANNEL_GROUP_LABELS[g]}
        </span>
      ))}
      <span>✓ Done on Shopify</span>
      <span>○ Pending</span>
      <span className="text-bloom-700">⚠️ Changed after setup</span>
      <span>🚫 / ✅ SKU conditions</span>
    </div>
  );
}
