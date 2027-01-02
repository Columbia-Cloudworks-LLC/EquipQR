import { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ReceiptText } from 'lucide-react';
import { OfficeReadStatus } from './OfficeReadStatus';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { usePaperworkAccess } from '@/features/finished-paperwork/usePaperworkAccess';
import { useAuth } from '@/hooks/useAuth';
import { useFormatTimestamp } from '@/hooks/useFormatTimestamp';
import type { Tables } from '@/integrations/supabase/types';
import { getQuickBooksInvoiceUrl } from '@/services/quickbooks/types';
import { type ReviewAction, useOfficeReview } from '../hooks/useOfficeReview';

type Review = Tables<'work_order_office_reviews'>;
type Props = { org: string; job: string; open: boolean };

function invoiceGuidance(row: Review) {
  if (row.delivery_confirmed) return 'Delivery confirmed in QuickBooks. Check the existing invoice before sending anything else.';
  if (row.decision === 'no_invoice') return 'No customer invoice.';
  if (row.decision === 'sent_elsewhere') return 'Invoice sent manually.';
  if (row.paperwork_state && row.paperwork_state !== 'posted') {
    return 'Finish billing in Finished paperwork. Check the existing slip before creating an invoice.';
  }
  if (row.invoice_sync_failed) return 'QuickBooks could not confirm the latest invoice status. Check the original before sending or creating another.';
  if (row.invoice_status === 'voided') return 'The QuickBooks invoice was voided. Check for a replacement before billing again.';
  if (row.invoice_status === 'draft') return 'QuickBooks draft. Check the existing invoice and send it in QuickBooks. Exporting alone does not send it.';
  if (row.invoice_linked || row.paperwork_state === 'posted') return 'Check delivery in QuickBooks. Send the existing invoice only if it is still unsent.';
  return 'Check for an existing invoice first. Use your usual billing system or export to QuickBooks if connected.';
}

function outcomeChoices(row: Review): [ReviewAction, string][] {
  const choices: [ReviewAction, string][] = [];
  if (row.needs_review) choices.push(['reviewed', row.needs_delivery ? 'Reviewed · Invoice still needed' : 'Mark reviewed']);
  if (!row.delivery_confirmed) {
    const posted = row.paperwork_state === 'posted' && row.invoice_linked && row.invoice_status !== 'voided';
    if (!row.paperwork_state || posted) choices.push(['sent_elsewhere', 'Invoice sent manually']);
    if (!row.paperwork_state) choices.push(['no_invoice', 'No customer invoice']);
  }
  if (row.decision) choices.push(['clear_decision', row.delivery_confirmed ? 'Clear manual decision' : 'Return to awaiting invoice']);
  if (!row.needs_review) choices.push(['reopen_review', 'Reopen review']);
  return choices;
}

function ReviewPaperworkLink({ org, slip }: { org: string; slip: string }) {
  const { user } = useAuth();
  const access = usePaperworkAccess(org, user?.id);
  if (access.isError) return (
    <div role="alert">
      <p>Could not check your paperwork access.</p>
      <Button type="button" variant="outline" onClick={() => void access.refetch()}>Retry access check</Button>
    </div>
  );
  if (access.isPending) return <p role="status">Checking paperwork access…</p>;
  if (!access.data) return <p>Ask your shop owner to check this job in Finished paperwork or give you access.</p>;
  return (
    <Link className="inline-block py-2 font-medium text-primary underline" to={'/dashboard/finished-paperwork?slip=' + slip}>
      Open Finished paperwork
    </Link>
  );
}

function OfficeReviewForm({ row, open, save }: {
  row: Review; open: boolean; save: ReturnType<typeof useOfficeReview>['save'];
}) {
  const { formatDateTime } = useFormatTimestamp();
  const id = useId();
  const [editing, setEditing] = useState(open && !!row.needs_attention && !save.isSuccess && !save.isPending);
  const [action, setAction] = useState<ReviewAction>();
  const [note, setNote] = useState('');
  const noteLabel = action === 'no_invoice' ? 'Reason' : action === 'sent_elsewhere' ? 'Invoice reference' : null;
  const env = row.quickbooks_invoice_environment;
  const invoiceUrl = row.invoice_linked && row.quickbooks_invoice_id && (env === 'production' || env === 'sandbox')
    ? getQuickBooksInvoiceUrl(row.quickbooks_invoice_id, env) : null;
  const ready = action && !save.isPending && (!noteLabel || (note.trim().length > 0 && note.trim().length <= 300));
  const revision = row.review_key;

  return (
    <>
      <div className="flex flex-wrap gap-x-3 gap-y-1 font-medium">
        <span>{row.needs_review ? 'Needs review' : 'Reviewed'}</span>
        {row.needs_delivery && <span className="text-muted-foreground">Awaiting invoice delivery</span>}
      </div>
      <p>{invoiceGuidance(row)}</p>
      {row.reviewed_at && (
        <p className="text-xs text-muted-foreground">
          Reviewed{row.reviewed_by_name && ' by ' + row.reviewed_by_name} · {formatDateTime(row.reviewed_at)}
        </p>
      )}
      {row.decision && (
        <div className="space-y-1">
          <p>{row.decision === 'sent_elsewhere' ? 'Invoice reference' : 'Reason'} · {row.decision_note}</p>
          {row.decision_at && <p className="text-xs text-muted-foreground">
            Recorded{row.decision_by_name && ' by ' + row.decision_by_name} · {formatDateTime(row.decision_at)}
          </p>}
        </div>
      )}
      {row.paperwork_id && row.organization_id && <ReviewPaperworkLink org={row.organization_id} slip={row.paperwork_id} />}
      {invoiceUrl && (
        <a className="block w-fit py-2 font-medium text-primary underline" target="_blank" rel="noopener noreferrer" href={invoiceUrl}>
          View invoice in QuickBooks
        </a>
      )}
      {save.isSuccess && <p role="status" className="font-medium text-success">
        {save.data ? 'Office review saved.' : 'No change. This review is already saved.'}
      </p>}
      {save.isError && <p role="alert" className="text-destructive">Could not confirm the save. Check the latest details before trying again.</p>}
      {!editing ? (
        <Button type="button" className="min-h-11" variant="outline" onClick={() => { save.reset(); setEditing(true); }}>
          {row.needs_review ? 'Review job' : 'Correct review'}
        </Button>
      ) : (
        <form className="space-y-2 border-t pt-2" onSubmit={event => {
          event.preventDefault();
          if (!ready || !action || !revision) return;
          save.mutate({ action, key: revision, note: noteLabel ? note.trim() : undefined }, {
            onSuccess: () => { setAction(undefined); setNote(''); setEditing(false); },
          });
        }}>
          <fieldset disabled={save.isPending} className="min-w-0">
            <legend className="mb-1 text-muted-foreground">
              Check the notes, parts and labor. Saving an office decision does not send or cancel an invoice.
            </legend>
            {outcomeChoices(row).map(([value, label]) => (
              <label key={value} className="flex min-h-11 cursor-pointer items-center gap-2 py-1">
                <input type="radio" name={id + '-outcome'} className="size-4 shrink-0 accent-primary"
                  checked={action === value} onChange={() => {
                    setAction(value);
                    setNote(row.decision === value ? row.decision_note ?? '' : '');
                    save.reset();
                  }} />
                {label}
              </label>
            ))}
          </fieldset>
          {noteLabel && (
            <div className="space-y-2">
              <label htmlFor={id} className="block font-medium">{noteLabel}</label>
              <Textarea id={id} className="min-h-16 bg-background" value={note} maxLength={300} required
                onChange={e => setNote(e.target.value)} disabled={save.isPending} aria-describedby={id + '-hint'} />
              <p id={id + '-hint'} className="text-xs text-muted-foreground">
                {action === 'no_invoice' ? 'Explain why this job is not billed.'
                  : row.decision === 'sent_elsewhere' ? 'This corrects the current delivery reference. Check payment follow-up before changing it.'
                    : 'Record the invoice number or delivery reference for this completion only. Check earlier invoices in Payment follow-up.'}
                {' '}Office only · 300 characters maximum.
              </p>
            </div>
          )}
          {action === 'reopen_review' && <p>Return this job to review and clear any manual decision.</p>}
          {action === 'clear_decision' && <p>Remove the manual decision and keep the review.</p>}
          {noteLabel && row.invoice_linked && <p>Check the linked invoice to prevent duplicate billing.</p>}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={!ready} className="min-h-11">{save.isPending ? 'Saving…' : 'Save review'}</Button>
            <Button type="button" variant="outline" disabled={save.isPending} className="min-h-11"
              onClick={() => { setAction(undefined); setNote(''); setEditing(false); save.reset(); }}>Cancel</Button>
          </div>
        </form>
      )}
    </>
  );
}

export function OfficeReview({ org, job, open }: Props) {
  const { allowed, online, query, save } = useOfficeReview(org, job);
  const heading = useRef<HTMLHeadingElement>(null);
  const available = !!query.data && !query.isError;
  useEffect(() => {
    if (allowed && online && available && open) {
      heading.current?.focus({ preventScroll: true });
      heading.current?.scrollIntoView?.({ block: 'nearest' });
    }
  }, [allowed, online, available, open, job]);
  if (!allowed || (online && !query.isError && !query.isPending && !query.data) || (!online && !open)) return null;
  return (
    <section aria-label="Office review" className="min-w-0 space-y-2 rounded-lg border bg-card p-3 text-sm wrap-anywhere sm:p-4"
      data-clarity-mask="true">
      <h2 ref={heading} tabIndex={-1} className="flex scroll-mt-32 items-center gap-2 font-semibold">
        <ReceiptText aria-hidden className="size-4 text-primary" /> Office review
      </h2>
      {online && !query.isError && query.data
        ? <OfficeReviewForm key={query.data.review_key} row={query.data} open={open} save={save} />
        : <OfficeReadStatus subject="office review" online={online} query={query} />}
    </section>
  );
}
