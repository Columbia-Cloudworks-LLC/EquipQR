import { useRef, useState } from 'react';
import { FileUp } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { saveSlip } from './api';
import type { Desk } from './contract';
import { paperHeader, parsePapers, type DraftRow } from './importPaper';

export function PaperImport({ org, desk, onSaved }: { org: string; desk: Desk; onSaved: () => void }) {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<DraftRow[]>([]);
  const [error, setError] = useState('');
  const [count, setCount] = useState(0);
  const [busy, setBusy] = useState(false);
  const generation = useRef(0);
  const reading = useRef(false);
  const fresh = rows.filter((r) => !r.duplicate);
  const skipped = rows.length - fresh.length;
  const complete = count > 0 && count === fresh.length;

  async function read(file?: File) {
    const ticket = ++generation.current;
    setRows([]);
    setError('');
    setCount(0);
    if (!file) return;
    try {
      if (file.size > 2_000_000) throw new Error('Choose a CSV smaller than 2 MB.');
      const csv = await file.text();
      if (ticket === generation.current)
        setRows(
          parsePapers(
            csv,
            desk.slips.map((s) => s.paper.reference),
            desk.teams,
            desk.settings.aliases,
          ),
        );
    } catch (cause) {
      if (ticket === generation.current)
        setError(cause instanceof Error ? cause.message : 'Could not read that CSV.');
    }
  }

  async function save() {
    if (reading.current) return;
    reading.current = true;
    setBusy(true);
    setError('');
    let saved = count;
    try {
      for (const row of fresh.slice(count)) {
        await saveSlip(org, row.id, 0, row.paper);
        setCount(++saved);
      }
    } catch (cause) {
      setError(
        'Stopped at ' +
          fresh[saved].paper.reference +
          '. ' +
          (cause instanceof Error ? cause.message : 'Check your connection and resume.'),
      );
    } finally {
      reading.current = false;
      setBusy(false);
      if (saved > count) onSaved();
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (busy) return;
        if (!value) {
          generation.current++;
          setRows([]);
          setCount(0);
          setError('');
        }
        setOpen(value);
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline" type="button" size="sm">
          <FileUp aria-hidden />
          Import CSV
        </Button>
      </DialogTrigger>
      <DialogContent data-clarity-mask="true" className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Import finished paperwork</DialogTitle>
          <DialogDescription>
            Review up to 100 slips. Only drafts and holds are saved. Prices, equipment matches, stock and invoices
            need your confirmation.
          </DialogDescription>
        </DialogHeader>
        <label htmlFor="paperwork-csv" className="text-sm font-medium">
          Paperwork CSV
          <Input
            id="paperwork-csv"
            type="file"
            accept=".csv,text/csv"
            disabled={busy}
            onChange={(e) => void read(e.target.files?.[0])}
          />
        </label>
        <details className="text-sm">
          <summary className="cursor-pointer">Supported columns and dates</summary>
          <p className="my-2">
            Use a unique ticket_ref and the columns you have. Use YYYY-MM-DD or month/day/year. Two-digit years
            mean 2000–2099. Dates without a year wait for review.
          </p>
          <code className="block break-all rounded bg-muted p-2 text-xs">{paperHeader}</code>
        </details>
        {rows.length > 0 && (
          <>
            <p role="status" className="text-sm font-semibold">
              {count} of {fresh.length} new slips saved · {skipped} duplicate references skipped
            </p>
            {fresh.some((r) => r.paper.holds.includes('Customer or payer')) && (
              <p className="text-sm">
                Some names have no single billing match on your teams. We’ll hold those slips for{' '}
                {desk.settings.reviewer}. Keep the name on the paper and verify the payer before invoicing.
              </p>
            )}
            <ul className="max-h-56 divide-y overflow-auto rounded-md border text-sm">
              {rows.map(({ id, paper, duplicate }) => (
                <li key={id} className="p-2">
                  <strong>{paper.reference}</strong> · {paper.customer || 'Customer unknown'} ·{' '}
                  {paper.serviceDate || 'Check date'}
                  {!duplicate && (
                    <div className="mt-1 space-y-1 break-words text-xs">
                      <p>{paper.holds.includes('Resolve billing conflict') ? 'Choose billable or internal work before posting'
                        : paper.disposition === 'internal' ? 'Proposed internal work · no charge' : 'Proposed billable work'}</p>
                      {paper.po && <p>Proposed PO <strong>{paper.po}</strong> · verify against the original</p>}
                      {paper.source?.invoice_status_note && <p>Billing note · {paper.source.invoice_status_note}</p>}
                      {paper.source?.labor_and_billing_notes && <p>Time and billing · {paper.source.labor_and_billing_notes}</p>}
                      {paper.holds.includes('Confirm time') && <p>Check clock times, return travel and breaks before entering minutes.</p>}
                    </div>
                  )}
                  {!duplicate && !!paper.lines.length && (
                    <details className="mt-1 text-xs">
                      <summary className="cursor-pointer font-medium">
                        {paper.lines.length} proposed {paper.lines.length === 1 ? 'line' : 'lines'} · review source
                      </summary>
                      <ul className="divide-y">
                        {paper.lines.map((line) => (
                          <li className="py-1" key={line.id}>
                            <strong>
                              {line.quantity || '?'} {line.unit} · {line.description}
                            </strong>
                            <p className="break-words text-muted-foreground">{line.evidence}</p>
                          </li>
                        ))}
                      </ul>
                    </details>
                  )}
                  <span className="block text-xs text-muted-foreground">
                    {duplicate ? 'Skip duplicate' : paper.holds.join(' · ') || 'Draft for review'}
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => {
              setOpen(false);
              void read();
            }}
          >
            {complete ? 'View stack' : 'Close'}
          </Button>
          {!complete && (
            <Button type="button" disabled={!fresh.length || busy} onClick={() => void save()}>
              {busy ? 'Saving drafts…' : count ? 'Resume import' : 'Save drafts'}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
