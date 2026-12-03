import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Bell, CheckCircle2, History, Link2, ListChecks, Plus, Trash2, X } from 'lucide-react';
import {
  confirmUpdated, deleteReminder, getOffer, getRevision, linkSkuList, listEvents, listOfferDiffItems, listOfferSkuLists,
  listReminders, listRevisions, listSkuLists, listVersions, saveShopifyNote, unlinkSkuList, upsertReminder,
} from '../data/api';
import { revisionToComparable } from '../data/payload';
import type { OfferRow } from '../data/types';
import { CHANGE_LABELS, compareRevisions } from '../domain/diff';
import { MECHANIC_TYPE_LABELS } from '../domain/mechanic';
import { REMINDER_TRIGGER_LABELS, reminderFireDate, type ReminderTrigger } from '../domain/reminders';
import { fmtDate, fmtDateTime, fmtRange } from '../lib/dates';
import { displayCase, meaningfulNote } from '../lib/text';
import { AlertBadge, ChangeBadge, ChannelBadge, FieldChanges, FlagList, ShopifyState, SkuBadge, StatusBadge } from './badges';
import { DoneToggle } from './DoneToggle';
import { Badge, Button, Drawer, ErrorBox, Spinner, useToast } from './ui';

export function useOfferDrawer() {
  const [params, setParams] = useSearchParams();
  const open = (id: string) => {
    const p = new URLSearchParams(params);
    p.set('offer', id);
    setParams(p, { replace: false });
  };
  const close = () => {
    const p = new URLSearchParams(params);
    p.delete('offer');
    setParams(p, { replace: true });
  };
  return { offerId: params.get('offer'), open, close };
}

function invalidateOffer(qc: ReturnType<typeof useQueryClient>, id: string) {
  qc.invalidateQueries({ queryKey: ['offer', id] });
  qc.invalidateQueries({ queryKey: ['offers'] });
  qc.invalidateQueries({ queryKey: ['calendar'] });
  qc.invalidateQueries({ queryKey: ['alerts'] });
  qc.invalidateQueries({ queryKey: ['events', id] });
}

export function OfferDrawerHost() {
  const { offerId, close } = useOfferDrawer();
  return (
    <Drawer open={Boolean(offerId)} onClose={close} title={offerId ? <DrawerTitle id={offerId} /> : null}>
      {offerId && <OfferDetails id={offerId} />}
    </Drawer>
  );
}

function DrawerTitle({ id }: { id: string }) {
  const { data: o } = useQuery({ queryKey: ['offer', id], queryFn: () => getOffer(id) });
  if (!o) return <span className="text-slate-400">Offer</span>;
  return (
    <div>
      <div className="flex items-center gap-3">
        <DoneToggle o={o} />
        <h2 className="text-lg font-semibold leading-snug" dir="auto">{displayCase(o.description)}</h2>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <ChannelBadge o={o} />
        <ShopifyState o={o} />
        <StatusBadge o={o} />
        <ChangeBadge type={o.last_change} />
        <SkuBadge o={o} />
      </div>
    </div>
  );
}

function Section({ title, icon, children }: { title: string; icon?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="mb-6">
      <h3 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">{icon}{title}</h3>
      {children}
    </section>
  );
}

function OfferDetails({ id }: { id: string }) {
  const { data: o, isLoading, error } = useQuery({ queryKey: ['offer', id], queryFn: () => getOffer(id) });
  if (isLoading) return <Spinner />;
  if (error) return <ErrorBox error={error} />;
  if (!o) return <p className="text-sm text-slate-500">This offer no longer exists.</p>;
  return (
    <div>
      {o.needs_update && <AlertPanel o={o} />}
      <Section title="Offer">
        <dl className="grid grid-cols-[140px_1fr] gap-x-4 gap-y-2 text-sm">
          <dt className="text-slate-500">Mechanic</dt>
          <dd><span className="font-medium">{o.mechanic_label}</span> <span className="text-xs text-slate-400">({MECHANIC_TYPE_LABELS[o.mechanic_type as keyof typeof MECHANIC_TYPE_LABELS] ?? o.mechanic_type})</span>
            {o.mechanic_raw && o.mechanic_raw !== o.mechanic_label && <div className="whitespace-pre-line text-xs text-slate-500" dir="auto">Sheet: {o.mechanic_raw}</div>}
          </dd>
          <dt className="text-slate-500">Dates</dt>
          <dd className="font-medium">{fmtRange(o.start_date, o.end_date)}</dd>
          <dt className="text-slate-500">Channel</dt>
          <dd>{o.channel_label} <span className="text-xs text-slate-400">(sheet: {o.channel_raw || '—'})</span></dd>
          <dt className="text-slate-500">Brand</dt>
          <dd dir="auto">{displayCase(o.brand_key)}{o.scope && <span className="text-slate-500"> · {o.scope}</span>}</dd>
          <dt className="text-slate-500">Terms</dt>
          <dd dir="auto">{meaningfulNote(o.terms) || '—'}</dd>
          <dt className="text-slate-500">Notes</dt>
          <dd dir="auto" className="whitespace-pre-line" data-testid="drawer-notes">{meaningfulNote(o.notes) || '—'}</dd>
          {o.funding?.length > 0 && (
            <>
              <dt className="text-slate-500">Funding</dt>
              <dd className="flex flex-wrap gap-1">{o.funding.map((f, i) => <Badge key={i} tone="purple">{f.party} {f.pct}%</Badge>)}</dd>
            </>
          )}
          {o.done_at && (
            <>
              <dt className="text-slate-500">Done on Shopify</dt>
              <dd>{fmtDateTime(o.done_at)}</dd>
            </>
          )}
        </dl>
        {o.flags?.length > 0 && <div className="mt-3 rounded-lg bg-slate-50 p-3"><FlagList flags={o.flags} /></div>}
        <ShopifyNote o={o} />
      </Section>
      <SkuSection o={o} />
      <ReminderSection o={o} />
      <HistorySection o={o} />
    </div>
  );
}

function AlertPanel({ o }: { o: OfferRow }) {
  const qc = useQueryClient();
  const toast = useToast();
  const { data: doneRev } = useQuery({
    queryKey: ['revision', o.done_revision_id],
    queryFn: () => getRevision(o.done_revision_id!),
    enabled: Boolean(o.done_revision_id),
  });
  const changes = useMemo(() => {
    if (!doneRev) return [];
    return compareRevisions(revisionToComparable(doneRev), revisionToComparable(o)).filter((c) => c.critical);
  }, [doneRev, o]);
  const m = useMutation({
    mutationFn: () => confirmUpdated(o.offer_id),
    onSuccess: () => {
      toast(o.status === 'cancelled' ? 'Marked as switched off on Shopify' : 'Marked as updated on Shopify');
      invalidateOffer(qc, o.offer_id);
    },
    onError: (e) => toast((e as Error).message, 'error'),
  });
  return (
    <div className="mb-6 rounded-xl border-2 border-bloom-600 bg-bloom-50 p-4">
      <div className="mb-2"><AlertBadge o={o} /></div>
      {o.status === 'cancelled' ? (
        <p className="text-sm font-medium text-bloom-800">This offer was removed from the latest sheet while it is live on Shopify. Switch it off on Shopify.</p>
      ) : (
        <>
          <p className="mb-2 text-sm text-bloom-900">The sheet changed after you set this up. Update Shopify to match:</p>
          <FieldChanges changes={changes} />
        </>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button variant="primary" size="sm" loading={m.isPending} onClick={() => m.mutate()}>
          <CheckCircle2 className="h-4 w-4" />
          {o.status === 'cancelled' ? 'I switched it off on Shopify' : "I've updated Shopify"}
        </Button>
      </div>
    </div>
  );
}

function ShopifyNote({ o }: { o: OfferRow }) {
  const qc = useQueryClient();
  const [note, setNote] = useState(o.shopify_note ?? '');
  const m = useMutation({
    mutationFn: () => saveShopifyNote(o.offer_id, note),
    onSuccess: () => invalidateOffer(qc, o.offer_id),
  });
  return (
    <div className="mt-3">
      <label className="label">Shopify note (discount code, collection name …)</label>
      <div className="flex gap-2">
        <input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Automatic discount 'EUCERIN-1+50'" dir="auto" />
        <Button size="sm" onClick={() => m.mutate()} loading={m.isPending} disabled={note === (o.shopify_note ?? '')}>Save</Button>
      </div>
    </div>
  );
}

function SkuSection({ o }: { o: OfferRow }) {
  const qc = useQueryClient();
  const toast = useToast();
  const { data: linked = [] } = useQuery({ queryKey: ['offer-skus', o.offer_id], queryFn: () => listOfferSkuLists(o.offer_id) });
  const { data: all = [] } = useQuery({ queryKey: ['sku-lists'], queryFn: listSkuLists });
  const [pick, setPick] = useState('');
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['offer-skus', o.offer_id] });
    qc.invalidateQueries({ queryKey: ['sku-lists'] });
    invalidateOffer(qc, o.offer_id);
  };
  const link = useMutation({ mutationFn: () => linkSkuList([o.offer_id], pick), onSuccess: () => { setPick(''); refresh(); }, onError: (e) => toast((e as Error).message, 'error') });
  const unlink = useMutation({ mutationFn: (listId: string) => unlinkSkuList(o.offer_id, listId), onSuccess: refresh });
  const available = all.filter((l) => !linked.some((x) => x.id === l.id) && (l.kind === 'included' || l.kind === 'excluded'));
  return (
    <Section title="SKU conditions" icon={<ListChecks className="h-3.5 w-3.5" />}>
      {linked.length === 0 && <p className="text-sm text-slate-500">No Included / Excluded SKU list attached.</p>}
      <ul className="space-y-2">
        {linked.map((l) => {
          const latest = [...(l.versions ?? [])].sort((a, b) => b.seq - a.seq)[0];
          return (
            <li key={l.id} className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm">
              <div>
                <Link to={`/skus/${l.id}`} className="font-medium text-bloom-700 hover:underline">{l.name}</Link>
                <div className="text-xs text-slate-500">
                  {l.kind === 'excluded' ? '🚫 Excluded' : '✅ Included only'} · {latest?.item_count ?? 0} SKUs · v{latest?.seq ?? 0}
                </div>
              </div>
              <Button size="sm" variant="ghost" onClick={() => unlink.mutate(l.id)} title="Detach"><X className="h-4 w-4" /></Button>
            </li>
          );
        })}
      </ul>
      <div className="mt-2 flex gap-2">
        <select className="input" value={pick} onChange={(e) => setPick(e.target.value)}>
          <option value="">Attach an existing SKU list…</option>
          {available.map((l) => <option key={l.id} value={l.id}>{l.kind === 'excluded' ? '🚫' : '✅'} {l.name}</option>)}
        </select>
        <Button size="sm" disabled={!pick} loading={link.isPending} onClick={() => link.mutate()}><Link2 className="h-4 w-4" />Attach</Button>
      </div>
      <p className="mt-1 text-xs text-slate-500">New lists are uploaded on the <Link className="text-bloom-700 hover:underline" to="/skus">SKU Lists</Link> page.</p>
    </Section>
  );
}

function ReminderSection({ o }: { o: OfferRow }) {
  const qc = useQueryClient();
  const toast = useToast();
  const { data: reminders = [] } = useQuery({ queryKey: ['reminders', o.offer_id], queryFn: () => listReminders(o.offer_id) });
  const [trigger, setTrigger] = useState<ReminderTrigger>('day_before_start');
  const [offset, setOffset] = useState(0);
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['reminders', o.offer_id] });
    invalidateOffer(qc, o.offer_id);
  };
  const add = useMutation({
    mutationFn: () => upsertReminder({ offer_id: o.offer_id, trigger, offset_days: trigger === 'custom' ? offset : 0, enabled: true }),
    onSuccess: () => { refresh(); toast('Reminder saved'); },
    onError: (e) => toast((e as Error).message, 'error'),
  });
  const toggle = useMutation({
    mutationFn: (r: { trigger: ReminderTrigger; offset_days: number; enabled: boolean }) => upsertReminder({ offer_id: o.offer_id, ...r }),
    onSuccess: refresh,
  });
  const del = useMutation({ mutationFn: deleteReminder, onSuccess: refresh });
  return (
    <Section title="Email reminders" icon={<Bell className="h-3.5 w-3.5" />}>
      <ul className="space-y-2">
        {reminders.map((r) => {
          const fire = reminderFireDate(r.trigger, r.offset_days, o.start_date, o.end_date);
          return (
            <li key={r.id} className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm">
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={r.enabled} onChange={(e) => toggle.mutate({ trigger: r.trigger, offset_days: r.offset_days, enabled: e.target.checked })} className="h-4 w-4 accent-bloom-600" />
                <span>
                  {REMINDER_TRIGGER_LABELS[r.trigger]}{r.trigger === 'custom' && ` (${r.offset_days >= 0 ? '+' : ''}${r.offset_days} days)`}
                  <span className="block text-xs text-slate-500">
                    Sends {fmtDate(fire)} at 08:00 Cairo{r.last_sent_at && ` · last sent ${fmtDateTime(r.last_sent_at)}`}
                  </span>
                </span>
              </label>
              <Button size="sm" variant="ghost" onClick={() => del.mutate(r.id)} title="Delete"><Trash2 className="h-4 w-4" /></Button>
            </li>
          );
        })}
      </ul>
      <div className="mt-2 flex flex-wrap items-end gap-2">
        <select className="input w-auto" value={trigger} onChange={(e) => setTrigger(e.target.value as ReminderTrigger)}>
          {(Object.keys(REMINDER_TRIGGER_LABELS) as ReminderTrigger[]).map((t) => <option key={t} value={t}>{REMINDER_TRIGGER_LABELS[t]}</option>)}
        </select>
        {trigger === 'custom' && (
          <input type="number" className="input w-24" value={offset} onChange={(e) => setOffset(+e.target.value)} title="Days from start (negative = before)" />
        )}
        <Button size="sm" onClick={() => add.mutate()} loading={add.isPending} disabled={o.status !== 'active'}><Plus className="h-4 w-4" />Add reminder</Button>
      </div>
      <p className="mt-1 text-xs text-slate-500">Recipients are set in <Link className="text-bloom-700 hover:underline" to="/settings">Settings</Link>. Reminders follow date changes in newer sheet versions automatically.</p>
    </Section>
  );
}

function HistorySection({ o }: { o: OfferRow }) {
  const { data: revisions = [] } = useQuery({ queryKey: ['revisions', o.offer_id], queryFn: () => listRevisions(o.offer_id) });
  const { data: items = [] } = useQuery({ queryKey: ['offer-diffs', o.offer_id], queryFn: () => listOfferDiffItems(o.offer_id) });
  const { data: versions = [] } = useQuery({ queryKey: ['versions', o.campaign_id], queryFn: () => listVersions(o.campaign_id) });
  const { data: events = [] } = useQuery({ queryKey: ['events', o.offer_id], queryFn: () => listEvents(o.offer_id) });
  const vLabel = (id: string) => versions.find((v) => v.id === id)?.label ?? '?';
  const timeline = versions
    .map((v) => ({ v, item: items.find((i) => i.version_id === v.id), rev: revisions.find((r) => r.version_id === v.id) }))
    .filter((x) => x.item || x.rev);
  const EVENT_LABELS: Record<string, string> = {
    marked_done: '✔ Marked done on Shopify',
    unmarked_done: '○ Unmarked done',
    updated_on_shopify: '↻ Confirmed Shopify updated',
    alert_raised: '⚠️ Changed after Shopify setup',
    note: 'Note',
  };
  return (
    <Section title="Version history" icon={<History className="h-3.5 w-3.5" />}>
      <ol className="relative ml-2 border-l border-slate-200">
        {timeline.map(({ v, item, rev }) => (
          <li key={v.id} className="mb-3 ml-4">
            <span className="absolute -left-1.5 mt-1.5 h-3 w-3 rounded-full border-2 border-white bg-bloom-600" />
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="font-semibold">{v.label}</span>
              <span className="text-xs text-slate-400">issued {fmtDate(v.issued_on)}</span>
              {item && <ChangeBadge type={item.change_type} />}
              {item?.change_type === 'unchanged' && <span className="text-xs text-slate-400">{CHANGE_LABELS.unchanged}</span>}
            </div>
            {rev && <div className="text-xs text-slate-600">{rev.mechanic_label} · {fmtRange(rev.start_date, rev.end_date)} · {rev.channel_label}</div>}
            {item && item.field_changes?.length > 0 && <div className="mt-1"><FieldChanges changes={item.field_changes} /></div>}
          </li>
        ))}
      </ol>
      {events.length > 0 && (
        <>
          <h4 className="mb-1 mt-4 text-xs font-semibold uppercase tracking-wide text-slate-500">Shopify activity</h4>
          <ul className="space-y-1 text-xs text-slate-600">
            {events.map((e) => (
              <li key={e.id} className="flex justify-between gap-2">
                <span>{EVENT_LABELS[e.event] ?? e.event}{e.payload?.version_id ? ` (${vLabel(String(e.payload.version_id))})` : ''}</span>
                <span className="text-slate-400">{fmtDateTime(e.at)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      {o.needs_update && <p className="mt-2 flex items-center gap-1 text-xs text-bloom-700"><AlertTriangle className="h-3.5 w-3.5" />Shown changes compare what you set up with the current sheet.</p>}
    </Section>
  );
}
