import { useEffect, useState, type DragEvent } from 'react';
import { FileUp } from 'lucide-react';
import { parsePastedSkus, parseSkuWorkbook, type ParsedSkuSheet, type SkuItem } from '../domain/sku';
import { Button, Tabs } from './ui';

export interface SkuInputResult {
  items: SkuItem[];
  source: 'xlsx' | 'paste' | 'shopify_csv';
  fileName: string | null;
  info: string;
  warnings: string[];
}

/** Lets the user upload an Excel / CSV (Bloom list or Shopify export) or paste codes. */
export function SkuInput({ onReady, hint, allowMultiSheet, onSheets, initialFile }: {
  onReady: (r: SkuInputResult | null) => void;
  /** A file dropped elsewhere (e.g. on the SKU lists page) to read straight away. */
  initialFile?: File | null;
  hint?: string;
  allowMultiSheet?: boolean;
  onSheets?: (sheets: ParsedSkuSheet[], fileName: string) => void;
}) {
  const [mode, setMode] = useState<'file' | 'paste'>('file');
  const [sheets, setSheets] = useState<ParsedSkuSheet[]>([]);
  const [fileName, setFileName] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [dragging, setDragging] = useState(false);

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragging(false);
    const f = e.dataTransfer.files?.[0];
    if (!f) return;
    if (!/\.(xlsx|xls|csv)$/i.test(f.name)) {
      setError(`"${f.name}" is not an Excel or CSV file.`);
      return;
    }
    setMode('file');
    onFile(f);
  };

  useEffect(() => {
    if (initialFile) onFile(initialFile);
    // Only the file given when the input first appears is read automatically.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function onFile(f: File) {
    setError(null);
    try {
      const isCsv = /\.csv$/i.test(f.name);
      const parsed = isCsv ? parseSkuWorkbook(await f.text(), f.name) : parseSkuWorkbook(await f.arrayBuffer(), f.name);
      if (!parsed.length) throw new Error('No sheet with a Bloom Code / Barcode (or Shopify "Variant SKU" / "Variant Barcode") column was found.');
      setSheets(parsed);
      setFileName(f.name);
      onSheets?.(parsed, f.name);
      if (parsed.length === 1 || !allowMultiSheet) pick(parsed[0], f.name);
      else onReady(null);
    } catch (e) {
      setError((e as Error).message);
      onReady(null);
    }
  }

  function pick(s: ParsedSkuSheet, name: string) {
    onReady({
      items: s.items,
      source: s.source === 'shopify' ? 'shopify_csv' : 'xlsx',
      fileName: name,
      info: `${s.items.length} SKUs from sheet "${s.sheetName}"${s.duplicates ? `, ${s.duplicates} duplicates removed` : ''}${s.skipped ? `, ${s.skipped} rows without code skipped` : ''}`,
      warnings: s.warnings,
    });
  }

  function onPaste(v: string) {
    setText(v);
    const r = parsePastedSkus(v);
    onReady(r.items.length ? {
      items: r.items, source: 'paste', fileName: null,
      info: `${r.items.length} SKUs read${r.duplicates ? `, ${r.duplicates} duplicates removed` : ''}${r.skipped ? `, ${r.skipped} lines without a code skipped` : ''}`,
      warnings: [],
    } : null);
  }

  return (
    <div
      onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); setDragging(true); }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragging(false); }}
      onDrop={onDrop}
    >
      <Tabs value={mode} onChange={(m) => { setMode(m); onReady(null); }} tabs={[{ id: 'file', label: 'Excel / CSV file' }, { id: 'paste', label: 'Paste' }]} />
      <div className="pt-3">
        {mode === 'file' ? (
          <>
            <label
              data-testid="sku-dropzone"
              className={`flex cursor-pointer items-center gap-3 rounded-lg border-2 border-dashed px-4 py-5 text-sm transition ${dragging ? 'border-bloom-500 bg-bloom-50' : 'border-slate-300 bg-slate-50 hover:border-bloom-300'}`}
            >
              <FileUp className="h-5 w-5 text-bloom-600" />
              <span>{dragging ? 'Drop the file here' : fileName ?? 'Drag & drop a file here, or click to choose (Bloom list .xlsx, or Shopify product export .csv)'}</span>
              <input type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
            </label>
            {sheets.length > 1 && !allowMultiSheet && (
              <div className="mt-2 flex flex-wrap gap-2 text-sm">
                <span className="text-slate-500">Sheet:</span>
                {sheets.map((s) => <Button key={s.sheetName} size="sm" onClick={() => pick(s, fileName!)}>{s.sheetName} ({s.items.length})</Button>)}
              </div>
            )}
          </>
        ) : dragging ? (
          <div className="flex h-40 items-center justify-center rounded-lg border-2 border-dashed border-bloom-500 bg-bloom-50 text-sm text-bloom-700">Drop the file here</div>
        ) : (
          <textarea
            className="input h-40 font-mono text-xs"
            placeholder={'One SKU per line, e.g.\n14537\t3337875546430\tANTHELIOS Gel Cream 50ml\n\nor a list of barcodes / Bloom codes separated by commas'}
            value={text}
            onChange={(e) => onPaste(e.target.value)}
          />
        )}
        {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
        {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
      </div>
    </div>
  );
}
