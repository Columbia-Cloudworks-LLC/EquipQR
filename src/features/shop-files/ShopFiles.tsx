import { VideoGuideLink } from '@/components/support/VideoGuideLink';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Download, FileUp, Loader2 } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { importRows, reviewCsv, template, type ImportKind, type Review } from './importRows';

const EquipmentImport = lazy(() => import('@/features/equipment/components/ImportCsvWizard'));
const selectClass = 'h-10 w-full rounded-md border border-input bg-background px-3 text-sm';

function ExportPanel({ org }: { org: string }) {
  const [csv, setCsv] = useState(false);
  const [progress, setProgress] = useState('');
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);

  async function download() {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setProgress('Preparing download…');
    try {
      const { exportShop } = await import('./exportShop');
      await exportShop(org, csv, controller.signal, setProgress);
      toast.success('Shop export ready');
    } catch {
      if (!controller.signal.aborted) toast.error('Could not download all sections. Check your connection and try again.');
    } finally {
      controller.abort();
      active.current = null;
      setProgress('');
    }
  }

  return (
    <div className="min-w-0 space-y-3">
      <h4 className="font-medium">Owner export</h4>
      <VideoGuideLink article="administration/export-shop-data">Watch how to export shop data</VideoGuideLink>
      <p className="text-sm text-muted-foreground">
        Includes customer contacts, machines, jobs, costs, inventory, checklists and forms.
        Excludes private notes, uploads, scan logs and credentials. Store the file securely.
      </p>
      <select className={selectClass} aria-label="Shop export format" value={csv ? 'csv' : 'json'}
        onChange={e => setCsv(e.target.value === 'csv')} disabled={!!progress}>
        <option value="json">JSON · One file</option>
        <option value="csv">CSV · ZIP archive</option>
      </select>
      <div className="flex flex-wrap gap-2">
        <Button type="button" onClick={download} disabled={!!progress}>
          {progress ? <Loader2 className="animate-spin" /> : <Download />} Export shop data
        </Button>
        {progress && <Button type="button" variant="ghost" onClick={() => active.current?.abort()}>Cancel</Button>}
      </div>
      <p role="status" className="text-sm">{progress}</p>
    </div>
  );
}

function ImportPanel({ org, kind }: { org: string; kind: ImportKind }) {
  const client = useQueryClient();
  const [review, setReview] = useState<Review>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const input = useRef<HTMLInputElement>(null);

  async function choose(file?: File) {
    setReview(undefined);
    setMessage('');
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      setMessage('Choose a file under 2 MB.');
      return;
    }
    setBusy(true);
    try {
      setReview(await reviewCsv(kind, await file.text()));
    } catch {
      setMessage('Cannot read this file. Choose a UTF-8 CSV file.');
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    if (!review || review.errors.length || busy) return;
    setBusy(true);
    try {
      const result = await importRows(org, kind, review.rows);
      setMessage('Imported ' + result.inserted + '. Skipped ' + result.skipped + ' duplicates.');
      setReview(undefined);
      if (input.current) input.current.value = '';
      void client.invalidateQueries({ predicate: q => q.queryKey.includes(org) });
    } catch {
      setMessage('Import unconfirmed. Check your connection, then retry the same file. Duplicates are skipped.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3 text-sm">
      <p className="text-muted-foreground">
        Use a name for each row. We skip matches by {kind === 'customers'
          ? 'name or email.' : 'SKU or external ID, or by name when both are blank.'}
      </p>
      <Button type="button" variant="outline" size="sm" onClick={() => template(kind)}>
        <Download /> Download CSV template
      </Button>
      <Input ref={input} type="file" accept=".csv,text/csv" disabled={busy}
        aria-label="Choose CSV file" onChange={e => void choose(e.target.files?.[0])} />
      {review && (
        <div className="space-y-2 rounded-md border p-3 break-words">
          <p>{review.rows.length} ready · {review.errors.length} errors</p>
          {review.ignored.length > 0 && <p>Ignored columns include {review.ignored.slice(0, 5).join(', ')}</p>}
          {review.errors.length > 0 ? (
            <div role="alert" className="text-destructive">
              {review.errors.slice(0, 5).map(problem => <p key={problem}>{problem}</p>)}
              <p>Fix the file and choose it again. No rows have been saved.</p>
            </div>
          ) : (
            <>
              <ul className="text-muted-foreground">
                {review.rows.slice(0, 3).map((r, i) => (
                  <li key={i}>{[r.name, r.email ?? r.sku, r.quantity_on_hand].filter(v => v != null).join(' · ')}</li>
                ))}
              </ul>
              <Button type="button" onClick={save} disabled={busy}><FileUp /> Import {kind}</Button>
            </>
          )}
        </div>
      )}
      <p role="status">{busy ? 'Working…' : message}</p>
    </div>
  );
}

export function ShopFiles({ org, name, owner }: { org: string; name: string; owner: boolean }) {
  const [kind, setKind] = useState<ImportKind | 'equipment'>('customers');
  const [open, setOpen] = useState(false);
  return (
    <Card>
      <CardHeader>
        <CardTitle>Shop data</CardTitle>
        <CardDescription>Manage files for {name}.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-6 lg:grid-cols-2">
        <div className="min-w-0 space-y-3">
          <h4 className="font-medium">Import CSV</h4>
          <VideoGuideLink article="administration/import-csv">Watch how to import a CSV file</VideoGuideLink>
          <select className={selectClass} aria-label="Import record type" value={kind}
            onChange={e => setKind(e.target.value === 'equipment' ? 'equipment' : e.target.value === 'parts' ? 'parts' : 'customers')}>
            <option value="customers">Customers</option>
            <option value="parts">Parts</option>
            <option value="equipment">Equipment</option>
          </select>
          {kind === 'equipment' ? (
            <>
              <Button type="button" onClick={() => setOpen(true)}><FileUp /> Import equipment</Button>
              {open && <Suspense fallback={<p>Loading…</p>}>
                <EquipmentImport open onClose={() => setOpen(false)} organizationId={org} organizationName={name} />
              </Suspense>}
            </>
          ) : <ImportPanel org={org} key={kind} kind={kind} />}
        </div>
        {owner && <ExportPanel org={org} />}
      </CardContent>
    </Card>
  );
}
