import { useState } from 'react';
import { Copy, Download } from 'lucide-react';
import { skuLines, type SkuItem } from '../domain/sku';
import { copyText, downloadCsv } from '../lib/files';
import { Button, useToast } from './ui';

export function SkuTable({ items, max = 500, search = true }: { items: SkuItem[]; max?: number; search?: boolean }) {
  const [q, setQ] = useState('');
  const list = q ? items.filter((i) => `${i.bloomCode} ${i.barcode} ${i.name}`.toLowerCase().includes(q.toLowerCase())) : items;
  return (
    <div>
      {search && items.length > 10 && <input className="input mb-2" placeholder="Search code, barcode or name…" value={q} onChange={(e) => setQ(e.target.value)} />}
      <div className="max-h-[420px] overflow-auto rounded-lg border border-slate-200">
        <table className="w-full border-separate border-spacing-0 text-sm">
          <thead><tr><th className="th">Bloom Code</th><th className="th">Barcode</th><th className="th">SKU Name</th></tr></thead>
          <tbody>
            {list.slice(0, max).map((i, n) => (
              <tr key={`${i.barcode}-${i.bloomCode}-${n}`}>
                <td className="td font-mono text-xs">{i.bloomCode ?? '—'}</td>
                <td className="td font-mono text-xs">{i.barcode ?? '—'}</td>
                <td className="td" dir="auto">{i.name || <span className="text-slate-400">—</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {list.length > max && <p className="mt-1 text-xs text-slate-500">Showing {max} of {list.length}. Export to see all.</p>}
    </div>
  );
}

/** Copy barcodes / Bloom codes (comma or line separated) and CSV export for one list of SKUs. */
export function SkuCopyTools({ items, fileName }: { items: SkuItem[]; fileName: string }) {
  const toast = useToast();
  const copy = async (field: 'barcode' | 'bloomCode', sep: 'comma' | 'line') => {
    const text = skuLines(items, field, sep);
    if (!text) return toast('Nothing to copy', 'error');
    if (await copyText(text)) toast(`Copied ${text.split(sep === 'comma' ? ', ' : '\n').length} ${field === 'barcode' ? 'barcodes' : 'Bloom codes'}`);
  };
  return (
    <div className="flex flex-wrap gap-1.5">
      <Button size="sm" onClick={() => copy('barcode', 'comma')} disabled={!items.length}><Copy className="h-3.5 w-3.5" />Barcodes, comma</Button>
      <Button size="sm" onClick={() => copy('barcode', 'line')} disabled={!items.length}><Copy className="h-3.5 w-3.5" />Barcodes, lines</Button>
      <Button size="sm" onClick={() => copy('bloomCode', 'comma')} disabled={!items.length}><Copy className="h-3.5 w-3.5" />Bloom codes, comma</Button>
      <Button size="sm" onClick={() => copy('bloomCode', 'line')} disabled={!items.length}><Copy className="h-3.5 w-3.5" />Bloom codes, lines</Button>
      <Button size="sm" onClick={() => downloadCsv(items.map((i) => ({ 'Bloom Code': i.bloomCode, Barcode: i.barcode, 'SKU Name': i.name })), fileName)} disabled={!items.length}>
        <Download className="h-3.5 w-3.5" />CSV
      </Button>
    </div>
  );
}
