import clsx from 'clsx';
import { Check } from 'lucide-react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { setDone } from '../data/api';
import type { OfferRow } from '../data/types';
import { useToast } from './ui';

/** "Done on Shopify" checkbox with optimistic update. */
export function DoneToggle({ o, size = 'md' }: { o: OfferRow; size?: 'sm' | 'md' }) {
  const qc = useQueryClient();
  const toast = useToast();
  const m = useMutation({
    mutationFn: (done: boolean) => setDone(o.offer_id, done),
    onMutate: async (done) => {
      const patch = (rows?: OfferRow[]) =>
        rows?.map((r) => (r.offer_id === o.offer_id ? { ...r, is_done: done, needs_update: false, done_at: done ? new Date().toISOString() : null } : r));
      qc.setQueriesData<OfferRow[]>({ queryKey: ['offers'] }, patch);
      qc.setQueriesData<OfferRow[]>({ queryKey: ['calendar'] }, patch);
    },
    onError: (e) => toast(`Could not save: ${(e as Error).message}`, 'error'),
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['offers'] });
      qc.invalidateQueries({ queryKey: ['calendar'] });
      qc.invalidateQueries({ queryKey: ['offer', o.offer_id] });
      qc.invalidateQueries({ queryKey: ['alerts'] });
      qc.invalidateQueries({ queryKey: ['events', o.offer_id] });
    },
  });
  const disabled = o.status !== 'active' && !o.is_done;
  const box = size === 'sm' ? 'h-4 w-4' : 'h-5 w-5';
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={o.is_done}
      disabled={disabled || m.isPending}
      title={o.is_done ? 'Done on Shopify (click to undo)' : 'Mark as done on Shopify'}
      onClick={(e) => {
        e.stopPropagation();
        m.mutate(!o.is_done);
      }}
      className={clsx(
        'inline-flex shrink-0 items-center justify-center rounded border-2 transition disabled:opacity-40',
        box,
        o.is_done ? (o.needs_update ? 'border-bloom-600 bg-bloom-600 text-white' : 'border-emerald-600 bg-emerald-600 text-white') : 'border-slate-300 bg-white hover:border-emerald-500',
      )}
    >
      {o.is_done && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
    </button>
  );
}
