import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { FieldChanges } from '../components/badges';
import { PageHeader } from '../components/Layout';
import { useOfferDrawer } from '../components/OfferDrawer';
import { Badge, Button, Card, Empty, ErrorBox, Spinner, Stat } from '../components/ui';
import { listVersions, loadVersionRows } from '../data/api';
import { CHANGE_LABELS, compareStoredVersions, type PairDiffRow } from '../domain/diff';
import { fmtDate, fmtMonth, fmtRange } from '../lib/dates';
import { downloadXlsx } from '../lib/files';
import { useMonth } from '../lib/month';
import { displayCase } from '../lib/text';

type Kind = PairDiffRow['changeType'];

export function Compare() {
  const { month, campaign } = useMonth();
  const { open } = useOfferDrawer();
  const versionsQ = useQuery({ queryKey: ['versions', campaign?.id], queryFn: () => listVersions(campaign!.id), enabled: Boolean(campaign) });
  const versions = versionsQ.data ?? [];
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  const [kind, setKind] = useState<Kind | 'changes'>('changes');

  useEffect(() => {
    if (versions.length >= 2) {
      setA(versions[versions.length - 2].id);
      setB(versions[versions.length - 1].id);
    } else if (versions.length === 1) {
      setA(versions[0].id);
      setB(versions[0].id);
    }
  }, [versions]);

  const rowsQ = useQuery({
    queryKey: ['compare', a, b],
    enabled: Boolean(a && b),
    queryFn: async () => {
      const [ra, rb] = await Promise.all([loadVersionRows(a), loadVersionRows(b)]);
      const vb = versions.find((v) => v.id === b)!;
      return compareStoredVersions(ra, rb, vb.issued_on);
    },
  });

  const counts = useMemo(() => {
    const c: Record<Kind, number> = { added: 0, modified: 0, unchanged: 0, cancelled: 0, expired_dropped: 0 };
    rowsQ.data?.forEach((r) => c[r.changeType]++);
    return c;
  }, [rowsQ.data]);

  const shown = (rowsQ.data ?? [])
    .filter((r) => (kind === 'changes' ? r.changeType !== 'unchanged' : r.changeType === kind))
    .sort((x, y) => (x.after ?? x.before)!.description.localeCompare((y.after ?? y.before)!.description));

  const label = (id: string) => versions.find((v) => v.id === id)?.label ?? '';

  const exportRows = () =>
    downloadXlsx([{
      name: `${label(a)} vs ${label(b)}`.replace(/[\\/?*[\]:]/g, ''),
      rows: (rowsQ.data ?? []).filter((r) => r.changeType !== 'unchanged').map((r) => {
        const x = (r.after ?? r.before)!;
        return {
          Change: CHANGE_LABELS[r.changeType],
          Offer: x.description,
          Channel: x.channelLabel,
          'Old mechanic': r.before?.mechanicLabel ?? '',
          'New mechanic': r.after?.mechanicLabel ?? '',
          'Old dates': r.before ? fmtRange(r.before.startDate, r.before.endDate) : '',
          'New dates': r.after ? fmtRange(r.after.startDate, r.after.endDate) : '',
          Details: r.fieldChanges.map((f) => `${f.label}: ${f.old} → ${f.new}`).join('; '),
        };
      }),
    }], `bloom-compare-${month}-${label(a)}-${label(b)}.xlsx`);

  if (!campaign) return <><PageHeader title="Compare versions" /><Empty title={`No versions for ${fmtMonth(month)} yet.`} /></>;

  return (
    <>
      <PageHeader
        title="Compare versions"
        subtitle={`${fmtMonth(month)} · pick any two uploaded versions`}
        actions={<Button size="sm" onClick={exportRows} disabled={!rowsQ.data}><Download className="h-4 w-4" />Export changes</Button>}
      />
      <Card className="mb-4">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="label">Older version</label>
            <select className="input w-auto" value={a} onChange={(e) => setA(e.target.value)}>
              {versions.map((v) => <option key={v.id} value={v.id}>{v.label} · issued {fmtDate(v.issued_on)}</option>)}
            </select>
          </div>
          <span className="pb-2 text-slate-400">→</span>
          <div>
            <label className="label">Newer version</label>
            <select className="input w-auto" value={b} onChange={(e) => setB(e.target.value)}>
              {versions.map((v) => <option key={v.id} value={v.id}>{v.label} · issued {fmtDate(v.issued_on)}</option>)}
            </select>
          </div>
        </div>
      </Card>
      {rowsQ.isLoading ? <Spinner /> : rowsQ.error ? <ErrorBox error={rowsQ.error} /> : (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <Stat label="All changes" value={(rowsQ.data ?? []).length - counts.unchanged} onClick={() => setKind('changes')} active={kind === 'changes'} />
            <Stat label="Added" value={counts.added} tone="green" onClick={() => setKind('added')} active={kind === 'added'} />
            <Stat label="Modified" value={counts.modified} tone="amber" onClick={() => setKind('modified')} active={kind === 'modified'} />
            <Stat label="Cancelled" value={counts.cancelled} tone="red" onClick={() => setKind('cancelled')} active={kind === 'cancelled'} />
            <Stat label="Expired & dropped" value={counts.expired_dropped} onClick={() => setKind('expired_dropped')} active={kind === 'expired_dropped'} />
            <Stat label="Unchanged" value={counts.unchanged} onClick={() => setKind('unchanged')} active={kind === 'unchanged'} />
          </div>
          {shown.length === 0 ? <Empty title="No differences of this kind." /> : (
            <Card padded={false}>
              <ul className="divide-y divide-slate-100">
                {shown.map((r) => {
                  const x = (r.after ?? r.before)!;
                  return (
                    <li key={r.offerId} className="cursor-pointer px-4 py-3 hover:bg-slate-50" onClick={() => open(r.offerId)}>
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone={r.changeType === 'added' ? 'green' : r.changeType === 'modified' ? 'amber' : r.changeType === 'cancelled' ? 'red' : 'gray'}>{CHANGE_LABELS[r.changeType]}</Badge>
                        <span className="font-medium" dir="auto">{displayCase(x.description)}</span>
                        <span className="text-xs text-slate-500">{x.channelLabel}</span>
                      </div>
                      <div className="mt-0.5 text-sm text-slate-600">{x.mechanicLabel} · {fmtRange(x.startDate, x.endDate)}</div>
                      {r.fieldChanges.length > 0 && <div className="mt-1"><FieldChanges changes={r.fieldChanges} /></div>}
                    </li>
                  );
                })}
              </ul>
            </Card>
          )}
        </>
      )}
    </>
  );
}
