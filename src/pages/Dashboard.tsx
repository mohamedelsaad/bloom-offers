import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, ArrowRight, FileSpreadsheet } from 'lucide-react';
import { AlertBadge, ChannelBadge } from '../components/badges';
import { DoneToggle } from '../components/DoneToggle';
import { PageHeader } from '../components/Layout';
import { useOfferDrawer } from '../components/OfferDrawer';
import { Button, Card, Empty, Spinner, Stat } from '../components/ui';
import { listOffers, listOffersNeedingUpdate, listVersions } from '../data/api';
import type { OfferRow } from '../data/types';
import { CHANGE_LABELS } from '../domain/diff';
import { addDays, fmtDate, fmtDateTime, fmtMonth, fmtRange, todayISO } from '../lib/dates';
import { isActiveOn, monthStats, needsShopifyAction } from '../lib/filters';
import { useMonth } from '../lib/month';
import { displayCase } from '../lib/text';
import { ENDING_SOON_DAYS } from '../config/app';

function MiniList({ rows, empty }: { rows: OfferRow[]; empty: string }) {
  const { open } = useOfferDrawer();
  if (!rows.length) return <p className="text-sm text-slate-500">{empty}</p>;
  return (
    <ul className="divide-y divide-slate-100">
      {rows.slice(0, 8).map((o) => (
        <li key={o.offer_id} className="flex cursor-pointer items-center gap-3 py-2 hover:bg-slate-50" onClick={() => open(o.offer_id)}>
          <DoneToggle o={o} size="sm" />
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-medium" dir="auto">{displayCase(o.description)}</div>
            <div className="truncate text-xs text-slate-500">{o.mechanic_label} · {fmtRange(o.start_date, o.end_date)}</div>
          </div>
          <ChannelBadge o={o} />
        </li>
      ))}
      {rows.length > 8 && <li className="pt-2 text-xs text-slate-500">+{rows.length - 8} more</li>}
    </ul>
  );
}

export function Dashboard() {
  const { month, campaign, loading } = useMonth();
  const navigate = useNavigate();
  const { open } = useOfferDrawer();
  const offersQ = useQuery({ queryKey: ['offers', campaign?.id], queryFn: () => listOffers(campaign!.id), enabled: Boolean(campaign) });
  const versionsQ = useQuery({ queryKey: ['versions', campaign?.id], queryFn: () => listVersions(campaign!.id), enabled: Boolean(campaign) });
  const alertsQ = useQuery({ queryKey: ['alerts'], queryFn: listOffersNeedingUpdate });

  if (loading) return <Spinner />;
  const rows = offersQ.data ?? [];
  const s = monthStats(rows);
  const today = todayISO();
  const tomorrow = addDays(today, 1);
  const soon = addDays(today, ENDING_SOON_DAYS - 1);
  const shop = rows.filter((o) => o.status === 'active' && o.needs_shopify);
  const startingTomorrow = shop.filter((o) => o.start_date === tomorrow);
  const endingSoon = shop.filter((o) => o.end_date && o.end_date >= today && o.end_date <= soon);
  const activeNotDone = shop.filter((o) => isActiveOn(o, today) && needsShopifyAction(o));
  const latest = versionsQ.data?.at(-1);
  const alerts = alertsQ.data ?? [];

  return (
    <>
      <PageHeader
        title="Dashboard"
        subtitle={`${fmtMonth(month)} · today is ${fmtDate(today)}`}
        actions={<Button variant="primary" onClick={() => navigate('/upload')}><FileSpreadsheet className="h-4 w-4" />Upload new version</Button>}
      />

      {alerts.length > 0 && (
        <Card className="mb-4 border-2 border-bloom-600" title={<span className="flex items-center gap-2 text-bloom-700"><AlertTriangle className="h-4 w-4" />{alerts.length} offer(s) modified after Shopify setup: action required</span>}>
          <ul className="divide-y divide-slate-100">
            {alerts.slice(0, 10).map((o) => (
              <li key={o.offer_id} className="flex cursor-pointer flex-wrap items-center gap-2 py-2 hover:bg-bloom-50" onClick={() => open(o.offer_id)}>
                <span className="font-medium" dir="auto">{displayCase(o.description)}</span>
                <span className="text-xs text-slate-500">{o.channel_label} · {fmtMonth(o.campaign_month.slice(0, 7))}</span>
                <span className="ml-auto"><AlertBadge o={o} compact /></span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {!campaign ? (
        <Empty title={`No promo sheet for ${fmtMonth(month)} yet.`}>
          <Link to="/upload" className="font-medium text-bloom-700 hover:underline">Upload the first version</Link>
        </Empty>
      ) : offersQ.isLoading ? <Spinner /> : (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
            <Stat label="Total offers" value={s.total} hint={`${s.shopify} need Shopify`} onClick={() => navigate('/offers')} />
            <Stat label="Applied on Shopify" value={s.done} tone="green" hint={s.shopify ? `${Math.round((s.done / s.shopify) * 100)}% complete` : undefined} onClick={() => navigate('/report')} />
            <Stat label="Pending" value={s.pending} tone="amber" onClick={() => navigate('/report')} />
            <Stat label="Needs update" value={s.needsUpdate} tone="crimson" onClick={() => navigate('/report')} />
            <Stat label="Cancelled" value={s.cancelled} tone="red" onClick={() => navigate('/report')} />
          </div>
          <div className="grid gap-4 lg:grid-cols-3">
            <Card title={`Live today, not on Shopify yet (${activeNotDone.length})`}><MiniList rows={activeNotDone} empty="Everything live today is on Shopify. 🎉" /></Card>
            <Card title={`Starting tomorrow (${startingTomorrow.length})`}><MiniList rows={startingTomorrow} empty="Nothing starts tomorrow." /></Card>
            <Card title={`Ending in the next ${ENDING_SOON_DAYS} days (${endingSoon.length})`}><MiniList rows={endingSoon} empty="Nothing ends soon." /></Card>
          </div>
          {latest && (
            <Card className="mt-4" title="Latest sheet version" actions={<Link to="/compare" className="inline-flex items-center gap-1 text-sm font-medium text-bloom-700 hover:underline">Compare versions <ArrowRight className="h-4 w-4" /></Link>}>
              <div className="text-sm">
                <strong>{latest.label}</strong> · {latest.file_name} · issued {fmtDate(latest.issued_on)} · uploaded {fmtDateTime(latest.uploaded_at)}
                {(() => {
                  const c = (latest.parse_report as { counts?: Record<string, number> }).counts;
                  if (!c) return null;
                  return (
                    <div className="mt-1 text-slate-600">
                      {(['added', 'modified', 'cancelled', 'expired_dropped'] as const).map((k) => `${c[k] ?? 0} ${CHANGE_LABELS[k].toLowerCase()}`).join(' · ')}
                    </div>
                  );
                })()}
              </div>
            </Card>
          )}
        </>
      )}
    </>
  );
}
