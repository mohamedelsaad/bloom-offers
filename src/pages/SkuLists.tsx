import { useMemo, useState, type DragEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, GitCompare, Link2, Plus, Save, Scale, Upload as UploadIcon, X } from 'lucide-react';
import { PageHeader } from '../components/Layout';
import { useOfferDrawer } from '../components/OfferDrawer';
import { SkuCopyTools, SkuTable } from '../components/SkuTable';
import { SkuInput, type SkuInputResult } from '../components/SkuInput';
import { Badge, Button, Card, Empty, ErrorBox, Modal, Spinner, Stat, Tabs, useToast } from '../components/ui';
import {
  addSkuListVersion, createSkuList, linkSkuList, listOffers, listReconciliations, listSkuLists, loadSkuItems,
  renameSkuList, saveReconciliation, unlinkSkuList,
} from '../data/api';
import type { OfferRow, SkuList, SkuListVersion } from '../data/types';
import { detectIncludedExcluded, diffSkuLists, reconcileCollection, type ParsedSkuSheet, type ReconcileResult, type SkuItem, type SkuListKind } from '../domain/sku';
import { fmtDateTime, fmtRange } from '../lib/dates';
import { downloadCsv } from '../lib/files';
import { useMonth } from '../lib/month';
import { errorMessage } from '../lib/supabase';
import { displayCase } from '../lib/text';

const KIND_LABEL: Record<SkuListKind, string> = {
  included: '✅ Included SKUs',
  excluded: '🚫 Excluded SKUs',
  shopify_collection: 'Shopify collection snapshot',
  catalog: 'Brand catalogue',
};

type ListWithMeta = SkuList & { versions: SkuListVersion[]; links: { offer_id: string }[] };

function latestVersion(l: { versions: SkuListVersion[] }): SkuListVersion | undefined {
  return [...(l.versions ?? [])].sort((a, b) => b.seq - a.seq)[0];
}

// ---------------------------------------------------------------- list page
export function SkuLists() {
  const q = useQuery({ queryKey: ['sku-lists'], queryFn: listSkuLists });
  const [creating, setCreating] = useState(false);
  const [droppedFile, setDroppedFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [dropError, setDropError] = useState<string | null>(null);

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const f = e.dataTransfer.files?.[0];
    if (!f) return;
    if (!/\.(xlsx|xls|csv)$/i.test(f.name)) {
      setDropError(`"${f.name}" is not an Excel or CSV file.`);
      return;
    }
    setDropError(null);
    setDroppedFile(f);
    setCreating(true);
  };

  return (
    <>
      <PageHeader
        title="SKU lists"
        subtitle="Included / Excluded SKU lists linked to offers, list version diffs and Shopify collection reconciliation."
        actions={<Button variant="primary" onClick={() => { setDroppedFile(null); setCreating(true); }}><Plus className="h-4 w-4" />New list</Button>}
      />
      <label
        data-testid="sku-page-dropzone"
        onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={`mb-4 flex cursor-pointer items-center justify-center gap-2 rounded-xl border-2 border-dashed px-4 py-4 text-center text-sm transition ${dragging ? 'border-bloom-500 bg-bloom-50' : 'border-slate-300 bg-white text-slate-600 hover:border-bloom-300'}`}
      >
        <UploadIcon className="h-5 w-5 text-bloom-600" />
        <span>{dragging ? 'Drop the file here' : 'Drop an SKU workbook here or click to choose. A file with INCLUDED and EXCLUDED tabs imports both lists in one click.'}</span>
        <input type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) { setDroppedFile(f); setCreating(true); } e.target.value = ''; }} />
      </label>
      {dropError && <p className="mb-4 text-sm text-red-700">{dropError}</p>}
      {q.isLoading ? <Spinner /> : q.error ? <ErrorBox error={q.error} /> : !q.data?.length ? (
        <Empty title="No SKU lists yet.">Upload a file such as "Bloom Nov-2026 Promo Wave.xlsx": every INCLUDED / EXCLUDED sheet becomes a list.</Empty>
      ) : (
        <Card padded={false}>
          <table className="w-full border-separate border-spacing-0">
            <thead><tr><th className="th">List</th><th className="th">Type</th><th className="th">SKUs</th><th className="th">Version</th><th className="th">Linked offers</th><th className="th">Updated</th></tr></thead>
            <tbody>
              {(q.data as ListWithMeta[]).map((l) => {
                const v = latestVersion(l);
                return (
                  <tr key={l.id} className="hover:bg-slate-50">
                    <td className="td"><Link to={`/skus/${l.id}`} className="font-medium text-bloom-700 hover:underline">{l.name}</Link></td>
                    <td className="td">{KIND_LABEL[l.kind]}</td>
                    <td className="td tabular-nums">{v?.item_count ?? 0}</td>
                    <td className="td">v{v?.seq ?? 0}</td>
                    <td className="td">{l.links?.length ?? 0}</td>
                    <td className="td text-xs text-slate-500">{fmtDateTime(v?.created_at ?? l.created_at)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
      )}
      {creating && <NewListModal open initialFile={droppedFile} onClose={() => { setCreating(false); setDroppedFile(null); }} />}
    </>
  );
}

type SheetPlan = { include: boolean; kind: SkuListKind; target: string }; // target: 'new' or an existing list id

function NewListModal({ open, onClose, initialFile }: { open: boolean; onClose: () => void; initialFile?: File | null }) {
  const qc = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();
  const { campaign } = useMonth();
  const listsQ = useQuery({ queryKey: ['sku-lists'], queryFn: listSkuLists, enabled: open });
  const existing = (listsQ.data ?? []) as ListWithMeta[];
  const [name, setName] = useState('');
  const [kind, setKind] = useState<SkuListKind>('excluded');
  const [input, setInput] = useState<SkuInputResult | null>(null);
  const [sheets, setSheets] = useState<{ sheets: ParsedSkuSheet[]; fileName: string } | null>(null);
  const [plan, setPlan] = useState<Record<string, SheetPlan>>({});

  const multi = sheets && sheets.sheets.length > 1;
  const pair = multi ? detectIncludedExcluded(sheets!.sheets) : null;
  const baseName = (fileName: string) => name.trim() || fileName.replace(/\.\w+$/, '');
  const listName = (s: ParsedSkuSheet) => `${baseName(sheets!.fileName)} – ${s.sheetName}`;
  const chosen = multi ? sheets!.sheets.filter((s) => plan[s.sheetName]?.include) : [];

  // Default target per sheet: a list of the same type and name gets a new version, otherwise a new list is created.
  const defaultPlan = (all: ParsedSkuSheet[], fileName: string, lists: ListWithMeta[]): Record<string, SheetPlan> =>
    Object.fromEntries(all.map((s) => {
      const k = s.kindGuess ?? 'excluded';
      const nm = `${name.trim() || fileName.replace(/\.\w+$/, '')} – ${s.sheetName}`;
      const match = lists.find((l) => l.kind === k && l.name.trim().toLowerCase() === nm.toLowerCase());
      return [s.sheetName, { include: s.items.length > 0, kind: k, target: match?.id ?? 'new' }];
    }));

  const create = useMutation({
    mutationFn: async () => {
      if (multi) {
        const ids: string[] = [];
        for (const s of chosen) {
          const p = plan[s.sheetName];
          const listId = p.target !== 'new' ? p.target : (await createSkuList(listName(s), p.kind, campaign?.id ?? null)).id;
          await addSkuListVersion(listId, s.source === 'shopify' ? 'shopify_csv' : 'xlsx', sheets!.fileName, s.items);
          ids.push(listId);
        }
        return ids;
      }
      if (!input) throw new Error('Add SKUs first');
      const list = await createSkuList(name || input.fileName || 'SKU list', kind, campaign?.id ?? null);
      await addSkuListVersion(list.id, input.source, input.fileName, input.items);
      return [list.id];
    },
    onSuccess: (ids) => {
      qc.invalidateQueries({ queryKey: ['sku-lists'] });
      qc.invalidateQueries({ queryKey: ['offers'] });
      const updated = multi ? chosen.filter((s) => plan[s.sheetName].target !== 'new').length : 0;
      toast(multi ? `${ids.length - updated} list(s) created, ${updated} updated with a new version` : '1 list created');
      onClose();
      if (ids.length === 1) navigate(`/skus/${ids[0]}`);
    },
    onError: (e) => toast(errorMessage(e), 'error'),
  });

  const setSheetPlan = (sheet: string, patch: Partial<SheetPlan>) => setPlan((p) => ({ ...p, [sheet]: { ...p[sheet], ...patch } }));
  const pairChosen = pair && plan[pair.included.sheetName]?.include && plan[pair.excluded.sheetName]?.include;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="New SKU list"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={create.isPending} disabled={multi ? chosen.length === 0 : !input} onClick={() => create.mutate()} data-testid="sku-create">
            {multi ? (pairChosen && chosen.length === 2 ? 'Import both lists' : `Import ${chosen.length} list(s)`) : 'Create'}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <div>
          <label className="label">Name</label>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Vichy / CeraVe / LRP wave – Nov 2026" />
        </div>
        {!multi && (
          <div>
            <label className="label">Type</label>
            <select className="input" value={kind} onChange={(e) => setKind(e.target.value as SkuListKind)}>
              {(Object.keys(KIND_LABEL) as SkuListKind[]).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
            </select>
          </div>
        )}
        <SkuInput
          allowMultiSheet
          initialFile={initialFile}
          onReady={setInput}
          onSheets={(s, f) => {
            setSheets({ sheets: s, fileName: f });
            setPlan(defaultPlan(s, f, existing));
            if (s.length === 1 && s[0].kindGuess) setKind(s[0].kindGuess);
          }}
        />
        {multi && pair && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900" data-testid="pair-detected">
            <strong>INCLUDED and EXCLUDED tabs detected.</strong> "{pair.included.sheetName}" ({pair.included.items.length} SKUs) and
            "{pair.excluded.sheetName}" ({pair.excluded.items.length} SKUs) are imported together in one click.
          </div>
        )}
        {multi && (
          <div className="rounded-lg bg-slate-50 p-3 text-sm">
            <p className="mb-2 font-medium">This file has {sheets!.sheets.length} sheets:</p>
            <div className="space-y-2">
              {sheets!.sheets.map((s) => {
                const p = plan[s.sheetName] ?? { include: false, kind: 'excluded' as SkuListKind, target: 'new' };
                const sameKind = existing.filter((l) => l.kind === p.kind);
                return (
                  <div key={s.sheetName} className="rounded-md border border-slate-200 bg-white p-2">
                    <label className="flex items-center gap-2 font-medium">
                      <input type="checkbox" className="h-4 w-4 accent-bloom-600" checked={p.include} onChange={(e) => setSheetPlan(s.sheetName, { include: e.target.checked })} />
                      {s.sheetName} · {s.items.length} SKUs
                    </label>
                    {p.include && (
                      <div className="mt-2 grid gap-2 sm:grid-cols-2">
                        <select className="input" aria-label="List type" value={p.kind} onChange={(e) => setSheetPlan(s.sheetName, { kind: e.target.value as SkuListKind, target: 'new' })}>
                          {(Object.keys(KIND_LABEL) as SkuListKind[]).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
                        </select>
                        <select className="input" aria-label="Save to" value={p.target} onChange={(e) => setSheetPlan(s.sheetName, { target: e.target.value })}>
                          <option value="new">New list: {listName(s)}</option>
                          {sameKind.map((l) => <option key={l.id} value={l.id}>New version of: {l.name}</option>)}
                        </select>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
        {input && !multi && <p className="text-sm text-emerald-700">{input.info}</p>}
        {input?.warnings.map((w, i) => <p key={i} className="text-sm text-amber-700">{w}</p>)}
        {multi && chosen.flatMap((s) => s.warnings.map((w, i) => <p key={`${s.sheetName}${i}`} className="text-sm text-amber-700">{s.sheetName}: {w}</p>))}
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------- detail page
type DetailTab = 'items' | 'diff' | 'reconcile' | 'offers';

export function SkuListDetail() {
  const { id } = useParams();
  const q = useQuery({ queryKey: ['sku-lists'], queryFn: listSkuLists });
  const list = (q.data as ListWithMeta[] | undefined)?.find((l) => l.id === id);
  const versions = useMemo(() => [...(list?.versions ?? [])].sort((a, b) => b.seq - a.seq), [list]);
  const [versionId, setVersionId] = useState<string | null>(null);
  const current = versions.find((v) => v.id === versionId) ?? versions[0];
  const itemsQ = useQuery({ queryKey: ['sku-items', current?.id], queryFn: () => loadSkuItems(current!.id), enabled: Boolean(current) });
  const [tab, setTab] = useState<DetailTab>('items');
  const [uploading, setUploading] = useState(false);

  if (q.isLoading) return <Spinner />;
  if (!list) return <Empty title="List not found."><Link to="/skus" className="text-bloom-700">Back to SKU lists</Link></Empty>;

  return (
    <>
      <Link to="/skus" className="mb-2 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-700"><ArrowLeft className="h-4 w-4" />SKU lists</Link>
      <PageHeader
        title={list.name}
        subtitle={<>{KIND_LABEL[list.kind]} · {current?.item_count ?? 0} SKUs · version {current?.seq ?? 0} of {versions.length}</>}
        actions={
          <>
            <RenameButton list={list} />
            <select className="input w-auto" value={current?.id ?? ''} onChange={(e) => setVersionId(e.target.value)}>
              {versions.map((v) => <option key={v.id} value={v.id}>v{v.seq} · {v.item_count} SKUs · {fmtDateTime(v.created_at)}</option>)}
            </select>
            <Button variant="primary" onClick={() => setUploading(true)}><UploadIcon className="h-4 w-4" />Upload new version</Button>
          </>
        }
      />
      <div className="mb-4">
        <Tabs<DetailTab>
          value={tab}
          onChange={setTab}
          tabs={[
            { id: 'items', label: 'SKUs', count: current?.item_count },
            { id: 'diff', label: <><GitCompare className="h-4 w-4" />Version diff</> },
            { id: 'reconcile', label: <><Scale className="h-4 w-4" />Shopify reconciliation</> },
            { id: 'offers', label: <><Link2 className="h-4 w-4" />Linked offers</>, count: list.links?.length ?? 0 },
          ]}
        />
      </div>
      {tab === 'items' && (
        <Card actions={itemsQ.data && <SkuCopyTools items={itemsQ.data} fileName={`${list.name}-v${current?.seq}.csv`} />} title="SKUs in this version">
          {itemsQ.isLoading ? <Spinner /> : <SkuTable items={itemsQ.data ?? []} />}
        </Card>
      )}
      {tab === 'diff' && <VersionDiff list={list} versions={versions} />}
      {tab === 'reconcile' && current && itemsQ.data && <Reconcile list={list} versions={versions} current={current} items={itemsQ.data} />}
      {tab === 'offers' && <LinkedOffers list={list} />}
      <NewVersionModal open={uploading} onClose={() => setUploading(false)} list={list} previous={itemsQ.data ?? []} onSaved={(vid) => { setVersionId(vid); setTab('diff'); }} />
    </>
  );
}

function RenameButton({ list }: { list: SkuList }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(list.name);
  const m = useMutation({ mutationFn: () => renameSkuList(list.id, name), onSuccess: () => { qc.invalidateQueries({ queryKey: ['sku-lists'] }); setOpen(false); } });
  return (
    <>
      <Button variant="ghost" onClick={() => setOpen(true)}>Rename</Button>
      <Modal open={open} onClose={() => setOpen(false)} title="Rename list" footer={<Button variant="primary" loading={m.isPending} onClick={() => m.mutate()}>Save</Button>}>
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
      </Modal>
    </>
  );
}

function NewVersionModal({ open, onClose, list, previous, onSaved }: { open: boolean; onClose: () => void; list: SkuList; previous: SkuItem[]; onSaved: (id: string) => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [input, setInput] = useState<SkuInputResult | null>(null);
  const preview = input ? diffSkuLists(previous, input.items) : null;
  const m = useMutation({
    mutationFn: () => addSkuListVersion(list.id, input!.source, input!.fileName, input!.items),
    onSuccess: (vid) => {
      qc.invalidateQueries({ queryKey: ['sku-lists'] });
      qc.invalidateQueries({ queryKey: ['offers'] });
      toast('New version saved');
      onSaved(vid);
      onClose();
    },
    onError: (e) => toast(errorMessage(e), 'error'),
  });
  return (
    <Modal open={open} onClose={onClose} title={`New version of "${list.name}"`} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!input} loading={m.isPending} onClick={() => m.mutate()}><Save className="h-4 w-4" />Save version</Button></>}>
      <SkuInput onReady={setInput} hint="The new list is compared with the current version before you save." />
      {input && <p className="mt-2 text-sm text-emerald-700">{input.info}</p>}
      {preview && (
        <div className="mt-2 flex flex-wrap gap-2 text-sm">
          <Badge tone="green">+{preview.added.length} added</Badge>
          <Badge tone="red">−{preview.removed.length} removed</Badge>
          <Badge tone="amber">{preview.renamed.length} renamed</Badge>
          <Badge>{preview.unchanged.length} unchanged</Badge>
          {preview.conflicts.length > 0 && <Badge tone="crimson">{preview.conflicts.length} conflicts</Badge>}
        </div>
      )}
    </Modal>
  );
}

function VersionDiff({ list, versions }: { list: SkuList; versions: SkuListVersion[] }) {
  const [a, setA] = useState(versions[1]?.id ?? versions[0]?.id ?? '');
  const [b, setB] = useState(versions[0]?.id ?? '');
  const q = useQuery({
    queryKey: ['sku-diff', a, b],
    enabled: Boolean(a && b),
    queryFn: async () => diffSkuLists(await loadSkuItems(a), await loadSkuItems(b)),
  });
  if (versions.length < 2) return <Empty title="Only one version so far.">Upload a new version of this list to see what changed.</Empty>;
  const d = q.data;
  return (
    <div className="space-y-4">
      <Card>
        <div className="flex flex-wrap items-end gap-3">
          <div><label className="label">Old list</label><select className="input w-auto" value={a} onChange={(e) => setA(e.target.value)}>{versions.map((v) => <option key={v.id} value={v.id}>v{v.seq} ({v.item_count})</option>)}</select></div>
          <span className="pb-2 text-slate-400">→</span>
          <div><label className="label">New list</label><select className="input w-auto" value={b} onChange={(e) => setB(e.target.value)}>{versions.map((v) => <option key={v.id} value={v.id}>v{v.seq} ({v.item_count})</option>)}</select></div>
        </div>
      </Card>
      {q.isLoading || !d ? <Spinner /> : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="Added to list" value={d.added.length} tone="green" />
            <Stat label="Removed from list" value={d.removed.length} tone="red" />
            <Stat label="Renamed" value={d.renamed.length} tone="amber" />
            <Stat label="Unchanged" value={d.unchanged.length} />
          </div>
          {list.kind === 'excluded' && (d.added.length > 0 || d.removed.length > 0) && (
            <p className="rounded-lg bg-sky-50 p-3 text-sm text-sky-900">
              For an Excluded list: SKUs <strong>added</strong> here must be <strong>removed</strong> from the Shopify discount collection, and SKUs <strong>removed</strong> here can be <strong>added</strong> back. Use the Shopify reconciliation tab for the exact plan.
            </p>
          )}
          <div className="grid gap-4 lg:grid-cols-2">
            <Card title={`Added (${d.added.length})`} actions={<SkuCopyTools items={d.added} fileName={`${list.name}-added.csv`} />}><SkuTable items={d.added} search={false} /></Card>
            <Card title={`Removed (${d.removed.length})`} actions={<SkuCopyTools items={d.removed} fileName={`${list.name}-removed.csv`} />}><SkuTable items={d.removed} search={false} /></Card>
          </div>
          {d.renamed.length > 0 && (
            <Card title={`Renamed (${d.renamed.length})`}>
              <ul className="space-y-1 text-sm">{d.renamed.map((r, i) => <li key={i}><span className="font-mono text-xs">{r.after.bloomCode ?? r.after.barcode}</span> {r.before.name} → <strong>{r.after.name}</strong></li>)}</ul>
            </Card>
          )}
          {d.conflicts.length > 0 && <ConflictBox conflicts={d.conflicts} />}
        </>
      )}
    </div>
  );
}

function ConflictBox({ conflicts }: { conflicts: { item: SkuItem; other: SkuItem | null; reason: string }[] }) {
  return (
    <Card title={`Conflicts to check by hand (${conflicts.length})`}>
      <ul className="space-y-1 text-sm text-red-700">
        {conflicts.map((c, i) => <li key={i}>{c.item.bloomCode ?? '—'} / {c.item.barcode ?? '—'} {c.item.name}: {c.reason}</li>)}
      </ul>
    </Card>
  );
}

function Reconcile({ list, versions, current, items }: { list: ListWithMeta; versions: SkuListVersion[]; current: SkuListVersion; items: SkuItem[] }) {
  const toast = useToast();
  const qc = useQueryClient();
  const [collection, setCollection] = useState<SkuInputResult | null>(null);
  const [catalog, setCatalog] = useState<SkuInputResult | null>(null);
  const [result, setResult] = useState<ReconcileResult | null>(null);
  const prev = versions.find((v) => v.seq === current.seq - 1);
  const prevQ = useQuery({ queryKey: ['sku-items', prev?.id], queryFn: () => loadSkuItems(prev!.id), enabled: Boolean(prev) && list.kind === 'excluded' });
  const history = useQuery({ queryKey: ['reconciliations', list.id], queryFn: () => listReconciliations(list.id) });

  const save = useMutation({
    mutationFn: () => saveReconciliation({
      sku_list_id: list.id,
      sku_list_version_id: current.id,
      offer_id: list.links?.[0]?.offer_id ?? null,
      collection_count: collection!.items.length,
      result: { add: result!.add.length, remove: result!.remove.length, unchanged: result!.unchanged.length, add_items: result!.add, remove_items: result!.remove },
    }),
    onSuccess: () => { toast('Reconciliation saved'); qc.invalidateQueries({ queryKey: ['reconciliations', list.id] }); },
    onError: (e) => toast(errorMessage(e), 'error'),
  });

  if (list.kind !== 'included' && list.kind !== 'excluded') {
    return <Empty title="Reconciliation works on Included or Excluded lists.">This list is a {KIND_LABEL[list.kind]}.</Empty>;
  }

  const run = () => {
    if (!collection) return;
    setResult(reconcileCollection({
      mode: list.kind as 'included' | 'excluded',
      target: items,
      previousTarget: prevQ.data,
      catalog: catalog?.items,
      collection: collection.items,
    }));
  };

  return (
    <div className="space-y-4">
      <Card title="1. Current Shopify collection">
        <SkuInput onReady={(r) => { setCollection(r); setResult(null); }} hint="Paste the barcodes / SKUs in the Shopify collection today, or upload a Shopify product export CSV (Variant SKU and Variant Barcode are read)." />
        {collection && <p className="mt-2 text-sm text-emerald-700">{collection.info}</p>}
        {collection?.warnings.map((w, i) => <p key={i} className="text-sm text-amber-700">{w}</p>)}
      </Card>
      {list.kind === 'excluded' && (
        <Card title="2. Optional: full brand catalogue">
          <p className="mb-2 text-sm text-slate-600">
            With an Excluded list, removals are always exact. To also know which SKUs to <strong>add</strong>, upload the brand's full catalogue
            {prev ? `, otherwise SKUs dropped from the exclusion list since v${prev.seq} are added back.` : '. Without it (and with only one list version) only removals can be calculated.'}
          </p>
          <SkuInput onReady={(r) => { setCatalog(r); setResult(null); }} />
          {catalog && <p className="mt-2 text-sm text-emerald-700">{catalog.info}</p>}
        </Card>
      )}
      <div className="flex justify-end"><Button variant="primary" disabled={!collection} onClick={run}><Scale className="h-4 w-4" />Build Shopify update plan</Button></div>
      {result && (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="Add to collection" value={result.add.length} tone="green" />
            <Stat label="Remove from collection" value={result.remove.length} tone="red" />
            <Stat label="Unchanged / verified" value={result.unchanged.length} />
            <Stat label="Conflicts" value={result.conflicts.length} tone={result.conflicts.length ? 'crimson' : 'gray'} />
          </div>
          {result.notes.map((n, i) => <p key={i} className="text-sm text-slate-600">{n}</p>)}
          <div className="grid gap-4 lg:grid-cols-2">
            <Card title={<span className="text-emerald-700">ADD to Shopify collection ({result.add.length})</span>} actions={<SkuCopyTools items={result.add} fileName={`${list.name}-ADD.csv`} />}>
              <p className="mb-2 text-xs text-slate-500">These SKUs should receive the discount.</p>
              <SkuTable items={result.add} search={false} />
            </Card>
            <Card title={<span className="text-red-700">REMOVE from Shopify collection ({result.remove.length})</span>} actions={<SkuCopyTools items={result.remove} fileName={`${list.name}-REMOVE.csv`} />}>
              <p className="mb-2 text-xs text-slate-500">These SKUs must NOT receive the discount.</p>
              <SkuTable items={result.remove} search={false} />
            </Card>
          </div>
          {result.conflicts.length > 0 && <ConflictBox conflicts={result.conflicts} />}
          <div className="flex flex-wrap justify-end gap-2">
            <Button onClick={() => downloadCsv([
              ...result.add.map((i) => ({ Action: 'ADD', 'Bloom Code': i.bloomCode, Barcode: i.barcode, 'SKU Name': i.name })),
              ...result.remove.map((i) => ({ Action: 'REMOVE', 'Bloom Code': i.bloomCode, Barcode: i.barcode, 'SKU Name': i.name })),
            ], `${list.name}-shopify-plan.csv`)}>Export full plan (CSV)</Button>
            <Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}><Save className="h-4 w-4" />Save this run</Button>
          </div>
        </>
      )}
      {history.data && history.data.length > 0 && (
        <Card title="Previous runs">
          <ul className="space-y-1 text-sm">
            {history.data.map((h) => <li key={h.id}>{fmtDateTime(h.created_at)}: collection {h.collection_count} SKUs → add {h.result.add}, remove {h.result.remove}, unchanged {h.result.unchanged}</li>)}
          </ul>
        </Card>
      )}
    </div>
  );
}

function LinkedOffers({ list }: { list: ListWithMeta }) {
  const qc = useQueryClient();
  const toast = useToast();
  const { open } = useOfferDrawer();
  const { campaign } = useMonth();
  const offersQ = useQuery({ queryKey: ['offers', campaign?.id], queryFn: () => listOffers(campaign!.id), enabled: Boolean(campaign) });
  const [search, setSearch] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const linkedIds = new Set(list.links?.map((l) => l.offer_id));
  const all = offersQ.data ?? [];
  const linked = all.filter((o) => linkedIds.has(o.offer_id));
  const otherMonths = (list.links?.length ?? 0) - linked.length;
  const candidates = all.filter((o) => !linkedIds.has(o.offer_id) && o.status === 'active' && (!search || o.description.toLowerCase().includes(search.toLowerCase())));
  const refresh = () => { qc.invalidateQueries({ queryKey: ['sku-lists'] }); qc.invalidateQueries({ queryKey: ['offers'] }); qc.invalidateQueries({ queryKey: ['calendar'] }); };
  const link = useMutation({ mutationFn: () => linkSkuList([...picked], list.id), onSuccess: () => { setPicked(new Set()); refresh(); toast('Linked'); } });
  const unlink = useMutation({ mutationFn: (oid: string) => unlinkSkuList(oid, list.id), onSuccess: refresh });
  const Row = ({ o, right }: { o: OfferRow; right: React.ReactNode }) => (
    <li className="flex items-center justify-between gap-2 py-2 text-sm">
      <button className="text-left hover:underline" onClick={() => open(o.offer_id)}>
        <span className="font-medium" dir="auto">{displayCase(o.description)}</span>
        <span className="block text-xs text-slate-500">{o.mechanic_label} · {fmtRange(o.start_date, o.end_date)} · {o.channel_label}</span>
      </button>
      {right}
    </li>
  );
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title={`Linked offers (${list.links?.length ?? 0})`}>
        {linked.length === 0 && <p className="text-sm text-slate-500">No offers in this month are linked.</p>}
        {otherMonths > 0 && <p className="mb-2 text-xs text-slate-500">{otherMonths} linked offer(s) belong to another month.</p>}
        <ul className="divide-y divide-slate-100">
          {linked.map((o) => <Row key={o.offer_id} o={o} right={<Button size="sm" variant="ghost" onClick={() => unlink.mutate(o.offer_id)}><X className="h-4 w-4" /></Button>} />)}
        </ul>
      </Card>
      <Card title="Attach to offers in this month" actions={<Button size="sm" variant="primary" disabled={!picked.size} loading={link.isPending} onClick={() => link.mutate()}>Attach {picked.size || ''}</Button>}>
        <input className="input mb-2" placeholder="Search offers, e.g. VICHY" value={search} onChange={(e) => setSearch(e.target.value)} />
        <ul className="max-h-[420px] divide-y divide-slate-100 overflow-auto">
          {candidates.slice(0, 200).map((o) => (
            <Row key={o.offer_id} o={o} right={
              <input type="checkbox" className="h-4 w-4 accent-bloom-600" checked={picked.has(o.offer_id)} onChange={(e) => {
                const n = new Set(picked);
                if (e.target.checked) n.add(o.offer_id);
                else n.delete(o.offer_id);
                setPicked(n);
              }} />
            } />
          ))}
        </ul>
      </Card>
    </div>
  );
}
