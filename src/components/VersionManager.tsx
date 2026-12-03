import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Trash2 } from 'lucide-react';
import { Badge, Button, Card, ErrorBox, Modal, Spinner, useToast } from './ui';
import { deleteCampaign, deleteLatestVersion, listOffers, listVersions } from '../data/api';
import type { Campaign, SheetVersion } from '../data/types';
import { fmtDate, fmtDateTime, fmtMonth } from '../lib/dates';
import { useMonth } from '../lib/month';
import { errorMessage } from '../lib/supabase';

type Target = { kind: 'version'; version: SheetVersion; previous: SheetVersion | null } | { kind: 'campaign'; campaign: Campaign };

const CONFIRM_WORD = 'DELETE';

/** Uploaded versions of the selected month, with Delete for the newest version or the whole month. */
export function VersionManager() {
  const { month, campaign } = useMonth();
  const [target, setTarget] = useState<Target | null>(null);
  const versionsQ = useQuery({ queryKey: ['versions', campaign?.id], queryFn: () => listVersions(campaign!.id), enabled: Boolean(campaign) });

  if (!campaign) return null;
  const versions = versionsQ.data ?? [];
  const latest = versions.at(-1);

  return (
    <Card
      className="mt-6"
      title={`Uploaded versions for ${fmtMonth(month)}`}
      actions={
        <Button size="sm" variant="ghost" className="text-red-700 hover:bg-red-50" onClick={() => setTarget({ kind: 'campaign', campaign })} data-testid="delete-campaign">
          <Trash2 className="h-4 w-4" />Delete whole month
        </Button>
      }
      padded={false}
    >
      {versionsQ.isLoading ? <div className="p-4"><Spinner /></div> : versionsQ.error ? <div className="p-4"><ErrorBox error={versionsQ.error} /></div> : (
        <ul className="divide-y divide-slate-100">
          {[...versions].reverse().map((v, i, arr) => {
            const isLatest = v.id === latest?.id;
            return (
              <li key={v.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5 text-sm">
                <strong className="w-14">{v.label}</strong>
                {isLatest && <Badge tone="green">Latest</Badge>}
                <span className="min-w-0 flex-1 truncate text-slate-600" title={v.file_name}>{v.file_name}</span>
                <span className="text-xs text-slate-500">issued {fmtDate(v.issued_on)} · uploaded {fmtDateTime(v.uploaded_at)}</span>
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-red-700 hover:bg-red-50"
                  disabled={!isLatest}
                  title={isLatest ? 'Delete this version' : 'Only the newest version can be deleted. Delete the newer ones first.'}
                  onClick={() => setTarget({ kind: 'version', version: v, previous: arr[i + 1] ?? null })}
                  data-testid={isLatest ? 'delete-latest-version' : undefined}
                >
                  <Trash2 className="h-4 w-4" />Delete
                </Button>
              </li>
            );
          })}
        </ul>
      )}
      {target && <ConfirmDelete target={target} versionsCount={versions.length} onClose={() => setTarget(null)} />}
    </Card>
  );
}

function ConfirmDelete({ target, versionsCount, onClose }: { target: Target; versionsCount: number; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const { month } = useMonth();
  const [typed, setTyped] = useState('');
  const campaignId = target.kind === 'campaign' ? target.campaign.id : target.version.campaign_id;
  const offersQ = useQuery({ queryKey: ['offers', campaignId], queryFn: () => listOffers(campaignId) });
  const offers = offersQ.data ?? [];

  const wholeMonth = target.kind === 'campaign' || !target.previous;
  const doomed = wholeMonth ? offers : offers.filter((o) => target.kind === 'version' && o.first_version_id === target.version.id);
  const doomedDone = doomed.filter((o) => o.is_done).length;
  const rolledBack = wholeMonth ? 0 : offers.length - doomed.length;

  const del = useMutation({
    mutationFn: () => (target.kind === 'campaign' ? deleteCampaign(target.campaign.id) : deleteLatestVersion(target.version.id)),
    onSuccess: async () => {
      await qc.invalidateQueries();
      toast(target.kind === 'campaign' || wholeMonth ? `${fmtMonth(month)} deleted.` : `${target.version.label} deleted. Offers are back to ${target.previous?.label}.`);
      onClose();
    },
  });

  const title = target.kind === 'campaign' ? `Delete ${fmtMonth(month)}?` : `Delete version ${target.version.label}?`;

  return (
    <Modal
      open
      onClose={onClose}
      title={title}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="danger" loading={del.isPending} disabled={typed.trim().toUpperCase() !== CONFIRM_WORD || offersQ.isLoading} onClick={() => del.mutate()} data-testid="confirm-delete">
            <Trash2 className="h-4 w-4" />Delete permanently
          </Button>
        </>
      }
    >
      <div className="space-y-3 text-sm">
        <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-red-900">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
          <div>This cannot be undone.</div>
        </div>
        {offersQ.isLoading ? <Spinner /> : wholeMonth ? (
          <ul className="list-disc space-y-1 pl-5">
            <li>All <strong>{versionsCount}</strong> uploaded version(s) of {fmtMonth(month)} and their original Excel files.</li>
            <li>All <strong>{offers.length}</strong> offers with their history, changes, reminders and SKU links.</li>
            <li><strong>{doomedDone}</strong> "Done on Shopify" tick(s). Offers you already set up on Shopify are not touched there.</li>
            <li>SKU lists are kept; they are only detached from this month.</li>
          </ul>
        ) : target.kind === 'version' && (
          <ul className="list-disc space-y-1 pl-5">
            <li>Version <strong>{target.version.label}</strong> ({target.version.file_name}) and its original Excel file.</li>
            <li><strong>{doomed.length}</strong> offer(s) that first appeared in {target.version.label} are removed{doomedDone ? <>, including <strong>{doomedDone}</strong> marked Done on Shopify</> : null}.</li>
            <li>The other <strong>{rolledBack}</strong> offers go back to exactly how <strong>{target.previous?.label}</strong> left them (dates, mechanics, status). Their Done ticks are kept.</li>
            <li>You can upload a corrected {target.version.label} right after.</li>
          </ul>
        )}
        <div>
          <label className="label" htmlFor="confirm-word">Type <strong>{CONFIRM_WORD}</strong> to confirm</label>
          <input id="confirm-word" className="input" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" data-testid="confirm-word" />
        </div>
        {del.error && <p className="text-sm text-red-700">{errorMessage(del.error)}</p>}
      </div>
    </Modal>
  );
}
