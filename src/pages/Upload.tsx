import { useEffect, useMemo, useState, type DragEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, FileSpreadsheet, UploadCloud } from 'lucide-react';
import { ChannelBadge, FieldChanges, FlagList } from '../components/badges';
import { PageHeader } from '../components/Layout';
import { VersionManager } from '../components/VersionManager';
import { Badge, Button, Card, Empty, ErrorBox, Spinner, Stat, Tabs, useToast } from '../components/ui';
import { getCampaignByMonth, ingestVersion, listOffers, loadDiffBase, uploadOriginalFile } from '../data/api';
import { buildIngestPayload } from '../data/payload';
import { CHANGE_LABELS, diffAgainstBase, type DiffResult } from '../domain/diff';
import { parsePromoWorkbook } from '../domain/parser';
import type { ComparableRevision, ParseResult, ParsedOffer } from '../domain/types';
import { fmtMonth, fmtRange, todayISO } from '../lib/dates';
import { sha256Hex } from '../lib/files';
import { useMonth } from '../lib/month';
import { errorMessage } from '../lib/supabase';
import { displayCase } from '../lib/text';

interface Loaded {
  file: File;
  buf: ArrayBuffer;
  sha: string;
}

type Tab = 'added' | 'modified' | 'cancelled' | 'expired_dropped' | 'unchanged' | 'flags' | 'suggestions';

export function Upload() {
  const { month: selectedMonth, setMonth } = useMonth();
  const qc = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);
  const [month, setMonthField] = useState(selectedMonth);
  const [label, setLabel] = useState('');
  const [issuedOn, setIssuedOn] = useState(todayISO());
  const [title, setTitle] = useState('');
  const [accepted, setAccepted] = useState<Map<number, string>>(new Map());
  const [tab, setTab] = useState<Tab>('added');
  const [dragging, setDragging] = useState(false);

  async function onFile(file: File) {
    setParseError(null);
    setAccepted(new Map());
    try {
      const buf = await file.arrayBuffer();
      const first = parsePromoWorkbook(buf, { fileName: file.name });
      const m = first.detectedMonth ?? selectedMonth;
      setMonthField(m);
      setLabel(first.detectedLabel ?? '');
      setIssuedOn(first.fileModified && first.fileModified <= todayISO() ? first.fileModified : todayISO());
      setTitle(first.title ?? '');
      setLoaded({ file, buf, sha: await sha256Hex(buf) });
    } catch (e) {
      setLoaded(null);
      setParseError(errorMessage(e));
    }
  }

  const parsed: ParseResult | null = useMemo(() => {
    if (!loaded) return null;
    try {
      return parsePromoWorkbook(loaded.buf, { fileName: loaded.file.name, campaignMonth: month });
    } catch {
      return null;
    }
  }, [loaded, month]);

  const baseQ = useQuery({
    queryKey: ['diff-base', month],
    enabled: Boolean(parsed),
    queryFn: async () => {
      const campaign = await getCampaignByMonth(month);
      const { base, latest } = await loadDiffBase(campaign?.id ?? null);
      const offers = campaign ? await listOffers(campaign.id) : [];
      return { campaign, base, latest, done: new Set(offers.filter((o) => o.is_done).map((o) => o.offer_id)) };
    },
  });

  useEffect(() => {
    if (baseQ.data && !label) {
      setLabel(baseQ.data.latest ? `V.${baseQ.data.latest.seq + 1}` : 'V.1');
    }
  }, [baseQ.data, label]);

  const diff: DiffResult | null = useMemo(() => {
    if (!parsed || !baseQ.data) return null;
    return diffAgainstBase(baseQ.data.base, parsed.offers, { issuedOn, forcedPairs: accepted });
  }, [parsed, baseQ.data, issuedOn, accepted]);

  const commit = useMutation({
    mutationFn: async () => {
      if (!loaded || !parsed || !diff || !baseQ.data) throw new Error('Nothing to save');
      const storagePath = await uploadOriginalFile(month, loaded.file, loaded.sha);
      const payload = buildIngestPayload(
        {
          campaignMonth: month, campaignTitle: title || null, label: label || 'V.?', fileName: loaded.file.name,
          fileSha256: loaded.sha, storagePath, issuedOn, baseVersionId: baseQ.data.latest?.id ?? null,
        },
        parsed,
        diff,
      );
      return ingestVersion(payload);
    },
    onSuccess: () => {
      toast(`${label} saved for ${fmtMonth(month)}`);
      qc.invalidateQueries();
      setMonth(month);
      navigate('/offers');
    },
    onError: (e) => toast(errorMessage(e), 'error'),
  });

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const f = e.dataTransfer.files?.[0];
    if (!f) return;
    if (!/\.(xlsx|xls|xlsm|csv)$/i.test(f.name)) {
      setParseError(`"${f.name}" is not an Excel file.`);
      return;
    }
    onFile(f);
  };

  const baseById = useMemo(() => new Map((baseQ.data?.base ?? []).map((b) => [b.offerId, b])), [baseQ.data]);
  const doneSet = baseQ.data?.done ?? new Set<string>();
  const affectedDone = diff
    ? [
        ...diff.matches.filter((m) => m.offerId && doneSet.has(m.offerId) && m.critical),
        ...diff.removed.filter((r) => doneSet.has(r.offerId) && r.changeType === 'cancelled'),
      ].length
    : 0;
  const flagged = parsed?.offers.filter((o) => o.flags.some((f) => f.severity !== 'info')) ?? [];

  return (
    <>
      <PageHeader title="Upload a promo sheet" subtitle="Each upload is saved as a new version; nothing is overwritten." />
      {!loaded && (
        <label
          data-testid="sheet-dropzone"
          onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          className={`flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed p-12 text-center transition ${dragging ? 'border-bloom-500 bg-bloom-50' : 'border-slate-300 bg-white hover:border-bloom-300'}`}
        >
          <UploadCloud className="mb-3 h-10 w-10 text-bloom-600" />
          <span className="font-medium">Drop the Excel file here or click to choose</span>
          <span className="mt-1 text-sm text-slate-500">e.g. "ALL NOVEMBER 2026 PROMOS - V.8.xlsx". The month and version are detected from the file name.</span>
          <input type="file" accept=".xlsx,.xls,.xlsm,.csv" className="hidden" onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
        </label>
      )}
      {parseError && <div className="mt-4"><ErrorBox error={parseError} /></div>}
      {!loaded && <VersionManager />}

      {loaded && parsed && (
        <div className="space-y-4">
          <Card
            title={<span className="flex items-center gap-2"><FileSpreadsheet className="h-4 w-4 text-emerald-600" />{loaded.file.name}</span>}
            actions={<Button size="sm" variant="ghost" onClick={() => { setLoaded(null); setLabel(''); }}>Choose another file</Button>}
          >
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label className="label">Campaign month</label>
                <input type="month" className="input" value={month} onChange={(e) => { setMonthField(e.target.value); setLabel(''); }} />
              </div>
              <div>
                <label className="label">Version label</label>
                <input className="input" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="V.8" />
              </div>
              <div>
                <label className="label">Sheet issued on</label>
                <input type="date" className="input" value={issuedOn} onChange={(e) => setIssuedOn(e.target.value)} />
                <p className="mt-1 text-xs text-slate-500">Waves missing from this sheet that ended before this date count as "expired", not cancelled.</p>
              </div>
              <div>
                <label className="label">Campaign title</label>
                <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Black Friday month offers" />
              </div>
            </div>
            <p className="mt-3 text-xs text-slate-500">
              Read sheet "{parsed.sheetName}", header on row {parsed.headerRow}, {parsed.offers.length} offers
              {parsed.duplicatesRemoved > 0 && `, ${parsed.duplicatesRemoved} duplicate row(s) removed`}.
              {baseQ.data?.latest ? ` Compared with ${baseQ.data.latest.label} (issued ${baseQ.data.latest.issued_on}).` : ' First version for this month.'}
            </p>
            {parsed.warnings.map((w, i) => <p key={i} className="mt-1 text-xs text-amber-700">{w}</p>)}
          </Card>

          {baseQ.isLoading && <Spinner label="Comparing with the previous version…" />}
          {baseQ.error && <ErrorBox error={baseQ.error} />}

          {diff && (
            <>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                <Stat label="Added" value={diff.counts.added} tone="green" onClick={() => setTab('added')} active={tab === 'added'} />
                <Stat label="Modified" value={diff.counts.modified + diff.counts.reinstated} tone="amber" onClick={() => setTab('modified')} active={tab === 'modified'} />
                <Stat label="Cancelled" value={diff.counts.cancelled} tone="red" onClick={() => setTab('cancelled')} active={tab === 'cancelled'} />
                <Stat label="Expired & dropped" value={diff.counts.expired_dropped} onClick={() => setTab('expired_dropped')} active={tab === 'expired_dropped'} />
                <Stat label="Unchanged" value={diff.counts.unchanged} onClick={() => setTab('unchanged')} active={tab === 'unchanged'} />
                <Stat label="Rows to check" value={flagged.length} tone={flagged.length ? 'amber' : 'gray'} onClick={() => setTab('flags')} active={tab === 'flags'} />
              </div>

              {affectedDone > 0 && (
                <div className="flex items-start gap-2 rounded-xl border-2 border-bloom-600 bg-bloom-50 p-4 text-sm text-bloom-900">
                  <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-bloom-600" />
                  <div><strong>{affectedDone} offer(s) already done on Shopify</strong> are changed or cancelled by this version. After saving they will show "MODIFIED AFTER SHOPIFY SETUP — ACTION REQUIRED".</div>
                </div>
              )}

              {diff.suggestions.length > 0 && (
                <div className="rounded-xl border border-sky-200 bg-sky-50 p-4 text-sm text-sky-900">
                  <strong>{diff.suggestions.length} possible rename(s) or channel change(s)</strong> need your decision.{' '}
                  <button className="font-medium underline" onClick={() => setTab('suggestions')}>Review them</button>
                </div>
              )}

              <Card padded={false}>
                <div className="px-4 pt-2">
                  <Tabs<Tab>
                    value={tab}
                    onChange={setTab}
                    tabs={[
                      { id: 'added', label: 'Added', count: diff.counts.added },
                      { id: 'modified', label: 'Modified', count: diff.counts.modified + diff.counts.reinstated },
                      { id: 'cancelled', label: 'Cancelled', count: diff.counts.cancelled },
                      { id: 'expired_dropped', label: 'Expired & dropped', count: diff.counts.expired_dropped },
                      { id: 'unchanged', label: 'Unchanged', count: diff.counts.unchanged },
                      { id: 'flags', label: 'Rows to check', count: flagged.length },
                      { id: 'suggestions', label: 'Possible matches', count: diff.suggestions.length },
                    ]}
                  />
                </div>
                <div className="p-4">
                  {tab === 'suggestions' ? (
                    <SuggestionList diff={diff} parsed={parsed} accepted={accepted} setAccepted={setAccepted} />
                  ) : tab === 'flags' ? (
                    flagged.length ? <RowList rows={flagged.map((o) => ({ o }))} showFlags /> : <Empty title="No problems found in this sheet." />
                  ) : tab === 'cancelled' || tab === 'expired_dropped' ? (
                    <RemovedList revs={diff.removed.filter((r) => r.changeType === tab).map((r) => ({ rev: r.rev, done: doneSet.has(r.offerId) }))} />
                  ) : (
                    <RowList
                      rows={diff.matches
                        .filter((m) => (tab === 'modified' ? m.changeType === 'modified' || m.changeType === 'reinstated' : m.changeType === tab))
                        .map((m) => ({
                          o: parsed.offers[m.newIndex],
                          changes: m.fieldChanges,
                          done: m.offerId ? doneSet.has(m.offerId) : false,
                          tag: m.changeType === 'reinstated' ? 'Reinstated' : m.matchMethod === 'manual' ? 'Matched by you' : undefined,
                          before: m.offerId ? baseById.get(m.offerId)?.rev : undefined,
                        }))}
                    />
                  )}
                </div>
              </Card>

              <div className="sticky bottom-0 z-10 -mx-4 flex flex-wrap items-center justify-end gap-3 border-t border-slate-200 bg-white/95 px-4 py-3 backdrop-blur sm:-mx-6 sm:px-6">
                <span className="text-sm text-slate-500">Saving creates {label || 'a new version'} for {fmtMonth(month)}. Done on Shopify states carry over automatically.</span>
                <Button variant="primary" loading={commit.isPending} onClick={() => commit.mutate()} disabled={!label}>
                  <CheckCircle2 className="h-4 w-4" />Save version
                </Button>
              </div>
            </>
          )}
        </div>
      )}
    </>
  );
}

function RowList({ rows, showFlags }: { rows: { o: ParsedOffer; changes?: import('../domain/types').FieldChange[]; done?: boolean; tag?: string; before?: ComparableRevision }[]; showFlags?: boolean }) {
  if (!rows.length) return <Empty title="Nothing here." />;
  return (
    <ul className="divide-y divide-slate-100">
      {rows.map(({ o, changes, done, tag }) => (
        <li key={o.rowNo} className="py-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-slate-400">Row {o.rowNo}</span>
            <span className="font-medium" dir="auto">{displayCase(o.description)}</span>
            <ChannelBadge o={{ channel_group: o.channel.group, channel_label: o.channel.label, needs_shopify: o.channel.needsShopify }} />
            {done && <Badge tone="crimson">Done on Shopify</Badge>}
            {tag && <Badge tone="blue">{tag}</Badge>}
          </div>
          <div className="mt-0.5 whitespace-pre-line text-sm text-slate-600" dir="auto">{o.mechanic.label} · {fmtRange(o.startDate, o.endDate)}</div>
          {changes && changes.length > 0 && <div className="mt-1"><FieldChanges changes={changes} /></div>}
          {(showFlags || o.flags.some((f) => f.severity === 'error')) && <div className="mt-1"><FlagList flags={o.flags} includeInfo={showFlags} /></div>}
        </li>
      ))}
    </ul>
  );
}

function RemovedList({ revs }: { revs: { rev: ComparableRevision; done: boolean }[] }) {
  if (!revs.length) return <Empty title="Nothing here." />;
  return (
    <ul className="divide-y divide-slate-100">
      {revs.map(({ rev, done }, i) => (
        <li key={i} className="py-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium" dir="auto">{displayCase(rev.description)}</span>
            <Badge>{rev.channelLabel}</Badge>
            {done && <Badge tone="crimson">Done on Shopify</Badge>}
          </div>
          <div className="mt-0.5 text-sm text-slate-600">{rev.mechanicLabel} · {fmtRange(rev.startDate, rev.endDate)}</div>
        </li>
      ))}
    </ul>
  );
}

function SuggestionList({ diff, parsed, accepted, setAccepted }: {
  diff: DiffResult; parsed: ParseResult; accepted: Map<number, string>; setAccepted: (m: Map<number, string>) => void;
}) {
  const acceptedPairs = [...accepted.entries()];
  if (!diff.suggestions.length && !acceptedPairs.length) return <Empty title="No possible matches to review." />;
  const toggle = (newIndex: number, offerId: string, on: boolean) => {
    const m = new Map(accepted);
    if (on) m.set(newIndex, offerId);
    else m.delete(newIndex);
    setAccepted(m);
  };
  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-600">
        These new rows look like an existing offer with a different name or channel. Confirm a match to keep its history and Done on Shopify state; otherwise the new row is "Added" and the old one "{CHANGE_LABELS.cancelled}".
      </p>
      {acceptedPairs.map(([i]) => (
        <div key={`a${i}`} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm">
          <span>Matched: <strong dir="auto">{displayCase(parsed.offers[i].description)}</strong> ({parsed.offers[i].channel.label})</span>
          <Button size="sm" onClick={() => toggle(i, '', false)}>Undo</Button>
        </div>
      ))}
      {diff.suggestions.map((s) => {
        const o = parsed.offers[s.newIndex];
        return (
          <div key={`${s.newIndex}-${s.offerId}`} className="rounded-lg border border-slate-200 p-3 text-sm">
            <div className="mb-1"><Badge tone="blue">{s.kind === 'possible_rename' ? `Possible rename (${Math.round(s.score * 100)}% similar)` : 'Channel changed?'}</Badge></div>
            <div className="grid gap-2 sm:grid-cols-2">
              <div><div className="label">Previous version</div><div dir="auto">{displayCase(s.oldDescription)}</div><div className="text-xs text-slate-500">{s.oldChannel}</div></div>
              <div><div className="label">This version</div><div dir="auto">{displayCase(o.description)}</div><div className="text-xs text-slate-500">{o.channel.label} · {o.mechanic.label} · {fmtRange(o.startDate, o.endDate)}</div></div>
            </div>
            <div className="mt-2 flex gap-2">
              <Button size="sm" variant="primary" onClick={() => toggle(s.newIndex, s.offerId, true)}>Same offer</Button>
              <span className="self-center text-xs text-slate-500">or leave it as a new offer</span>
            </div>
          </div>
        );
      })}
    </div>
  );
}
