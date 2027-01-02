import { useEffect, useId, useRef, useState } from 'react';
import { formatInTimeZone, fromZonedTime } from 'date-fns-tz';
import { WalletCards } from 'lucide-react';
import { OfficeReadStatus } from './OfficeReadStatus';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useFormatTimestamp } from '@/hooks/useFormatTimestamp';
import { formatCurrency } from '@/utils/currencyUtils';
import { getQuickBooksInvoiceUrl } from '@/services/quickbooks/types';
import { type Payment, type PaymentAction, usePaymentFollowUp } from '../hooks/usePaymentFollowUp';

type Save = ReturnType<typeof usePaymentFollowUp>['save'];
type Edit = { delivery: string; key: string; action: PaymentAction };
const localTime = "yyyy-MM-dd'T'HH:mm";
const confirmations = {
  schedule: 'Next check saved.',
  clear_check: 'Private check removed. The invoice stays in follow-up.',
  settle: 'Payment confirmation saved.',
  undo_settlement: 'Payment confirmation removed.',
  retract_delivery: 'Delivery record retracted.',
  restore_delivery: 'Delivery record restored.',
};

function PaymentEditor({ row, edit, save, close }: {
  row: Payment; edit: Edit; save: Save; close: () => void;
}) {
  const id = useId();
  const { timeZone } = useFormatTimestamp();
  const schedule = edit.action === 'schedule';
  const settle = edit.action === 'settle';
  const retract = edit.action === 'retract_delivery';
  const restore = edit.action === 'restore_delivery';
  const needsNote = schedule || settle || retract;
  const buttonLabel = schedule ? 'Save check' : settle ? 'Save payment confirmation' : retract ? 'Retract delivery record' :
    restore ? 'Restore delivery record' : row.payment_confirmed ? 'Remove manual verification' : 'Reopen payment follow-up';
  const [value, setValue] = useState(() => schedule && row.next_check_at ? formatInTimeZone(row.next_check_at, timeZone, localTime) : '');
  const [note, setNote] = useState(() => schedule ? row.check_note ?? '' : '');
  const [expired, setExpired] = useState(false);
  const changed = edit.key !== row.payment_key || (settle && !row.can_settle) ||
    (retract && !row.can_retract) || (restore && !row.retracted_at) ||
    (schedule && !row.needs_attention) || (edit.action === 'undo_settlement' && !row.settlement_reference);
  const when = value ? fromZonedTime(value, timeZone) : null;
  const valid = when && when.getTime() > Date.now() && formatInTimeZone(when, timeZone, localTime) === value;
  const ready = !changed && !save.isPending;
  const hasNote = note.trim().length > 0 && note.trim().length <= 300;

  function submit(action: PaymentAction) {
    if (!ready) return;
    const next = action === 'schedule' && valid && when.getTime() > Date.now() ? when.toISOString() : undefined;
    if (action === 'schedule' && !next) {
      setExpired(true);
      return;
    }
    const withNote = needsNote && action !== 'clear_check';
    if (withNote && !hasNote) return;
    save.mutate({ ...edit, action, note: withNote ? note.trim() : undefined, next }, { onSuccess: close });
  }

  return (
    <form className="min-w-0 space-y-3 border-t pt-2" onSubmit={event => { event.preventDefault(); submit(edit.action); }}>
      {schedule && (
        <div className="space-y-2">
          <label htmlFor={id + '-date'} className="block font-medium">Next check ({timeZone})</label>
          <Input id={id + '-date'} type="datetime-local" className="min-w-0 max-w-full max-[360px]:px-1.5 sm:w-64"
            value={value} required disabled={!ready} aria-invalid={Boolean(value && !valid)}
            onChange={e => { setValue(e.target.value); setExpired(false); }} />
          {(expired || (value && !valid)) && <p role="alert">Choose a future date and time in {timeZone}.</p>}
        </div>
      )}
      {settle && <p>Only confirm after verifying full payment in your records. A partial payment still needs follow-up.</p>}
      {retract && <p>Retract only an incorrect or duplicate delivery. This removes its reminder without marking it paid.</p>}
      {needsNote ? (
        <div className="space-y-2">
          <label htmlFor={id} className="block font-medium">{schedule ? 'Private note' : settle ? 'Payment reference' : 'Correction reason'}</label>
          <Textarea id={id} className="min-h-16 bg-background" maxLength={300} required disabled={!ready}
            value={note} onChange={event => setNote(event.target.value)} aria-describedby={id + '-hint'} />
          <p id={id + '-hint'} className="text-xs text-muted-foreground">
            {schedule ? 'Record what to check next.' : retract ? 'Explain why this delivery was incorrect.'
              : 'Use a receipt or payment ID. Leave out bank or card details.'}
            {' '}Office only · 300 characters maximum.
          </p>
        </div>
      ) : <p>{restore ? 'Put this invoice back in payment follow-up.' : row.payment_confirmed ? 'Remove the office reference. QuickBooks still confirms payment.'
        : 'Remove this office confirmation and check the payment again. This does not reverse a payment.'}</p>}
      {changed && !save.isPending && <p role="alert">This invoice changed. Cancel and review the latest details before saving.</p>}
      {save.isError && save.variables.delivery === edit.delivery && <p role="alert" className="text-destructive">Could not confirm this change. Review the latest details and retry.</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" className="min-h-11" disabled={!ready || (schedule && !valid) || (needsNote && !hasNote)}>
          {save.isPending ? 'Saving…' : buttonLabel}
        </Button>
        {schedule && row.next_check_at && (
          <Button type="button" className="min-h-11" variant="outline" disabled={!ready} onClick={() => submit('clear_check')}>Remove check</Button>
        )}
        <Button type="button" className="min-h-11" variant="ghost" disabled={save.isPending}
          onClick={() => { save.reset(); close(); }}>Cancel</Button>
      </div>
    </form>
  );
}

function paymentGuidance(row: Payment) {
  if (row.invoice_sync_failed) return 'QuickBooks sync failed. Check the original invoice and payment records first.';
  if (row.verify_first && row.quickbooks_invoice_id) return 'QuickBooks data may be old or incomplete. Check the original invoice and payment records first.';
  if (row.manual_delivery) return 'Verify payment against your records before contacting anyone.';
  return 'Verify the latest balance before contacting anyone.';
}

function PaymentDetails({ row, save }: { row: Payment; save: Save }) {
  const { timeZone, formatDate, formatDateTime } = useFormatTimestamp();
  const [edit, setEdit] = useState<Edit | null>(null);
  const open = (action: PaymentAction) => {
    if (!row.payment_key || !row.follow_up_id || save.isPending) return;
    save.reset();
    setEdit({ delivery: row.follow_up_id, key: row.payment_key, action });
  };
  const env = row.quickbooks_invoice_environment;
  const invoiceUrl = row.quickbooks_invoice_id && (env === 'production' || env === 'sandbox')
    ? getQuickBooksInvoiceUrl(row.quickbooks_invoice_id, env) : null;
  const next = row.next_check_at ?? (!row.needs_check ? row.sort_at : null);

  return (
    <>
      {row.needs_attention ? (
        <>
          <div className="flex flex-wrap gap-x-3 gap-y-1 font-medium">
            <span>{row.needs_check ? 'Check now' : 'Check scheduled'}</span>
            {row.verify_first && <span>Verify first</span>}
            {row.invoice_status === 'partially_paid' && <span>Partially paid</span>}
            {row.overdue && <span>Overdue</span>}
            {row.due_today && <span>Due today</span>}
          </div>
          <p>{row.invoice_due_date ? 'Invoice due ' + formatDate(row.invoice_due_date) + ' (UTC)' : 'No invoice due date'}</p>
          <p>{paymentGuidance(row)} Do not send a second invoice.</p>
        </>
      ) : row.retracted_at ? (
        <div className="space-y-1">
          <p className="font-medium">Delivery record retracted</p>
          <p>Correction reason · {row.retraction_reason}</p>
          <p className="text-xs text-muted-foreground">
            Retracted{row.retracted_by_name && ' by ' + row.retracted_by_name} · {formatDateTime(row.retracted_at)} ({timeZone})
          </p>
        </div>
      ) : <p className="font-medium">{row.payment_confirmed ? 'Payment confirmed in QuickBooks' : 'Payment confirmed by the office'}</p>}
      <div className="space-y-1 text-xs text-muted-foreground">
        <p>{row.manual_delivery ? 'Sent manually' : 'QuickBooks delivery'}
          {row.delivery_at && (row.delivery_estimated ? ' · Estimated ' : ' · ') + formatDate(row.delivery_at)}
          {row.delivery_reference && ' · ' + row.delivery_reference}</p>
        {row.quickbooks_invoice_id && row.needs_attention && (
          <p>{!row.verify_first && !row.invoice_sync_failed && row.invoice_last_checked_at && row.invoice_balance_cents != null
            ? 'Saved balance ' + formatCurrency(row.invoice_balance_cents) : 'Verify the balance in QuickBooks.'}</p>
        )}
        {row.invoice_last_checked_at && <p>Last invoice check · {formatDateTime(row.invoice_last_checked_at)} ({timeZone})</p>}
      </div>
      {invoiceUrl && row.needs_attention && (
        <a className="inline-block py-2 font-medium text-primary underline" target="_blank" rel="noopener noreferrer" href={invoiceUrl}>
          Verify in QuickBooks
        </a>
      )}
      {row.needs_attention && next && (
        <div className="space-y-1 rounded-md bg-muted/50 p-2">
          <p className="font-medium">{row.needs_check ? 'Check due ' : 'Next check '}
            <time dateTime={next}>{formatDateTime(next)} ({timeZone})</time></p>
          {row.check_note && <p className="whitespace-pre-wrap">Private note · {row.check_note}</p>}
          {row.check_recorded_at && <p className="text-xs text-muted-foreground">
            Set{row.check_by_name && ' by ' + row.check_by_name} · {formatDateTime(row.check_recorded_at)} ({timeZone})
          </p>}
        </div>
      )}
      {row.settlement_reference && (
        <div className="space-y-1">
          <p>Payment reference · {row.settlement_reference}</p>
          {row.settled_at && <p className="text-xs text-muted-foreground">
            Confirmed{row.settled_by_name && ' by ' + row.settled_by_name} · {formatDateTime(row.settled_at)} ({timeZone})
          </p>}
        </div>
      )}
      {row.needs_attention && !row.can_settle && (
        <p className="text-xs text-muted-foreground">Verify full payment in QuickBooks. An open or unverified balance stays in follow-up.</p>
      )}
      {save.isSuccess && save.variables.delivery === row.follow_up_id && <p role="status" className="font-medium text-success">
        {save.data ? confirmations[save.variables.action] : 'No change. This update is already saved.'}
      </p>}
      {(row.needs_attention || row.settlement_reference || row.retracted_at) && (
        <p className="text-xs text-muted-foreground">Office only. Saving sends no messages and makes no accounting changes.</p>
      )}
      {edit ? <PaymentEditor edit={edit} row={row} save={save} close={() => setEdit(null)} /> : (
        <fieldset disabled={save.isPending} className="flex min-w-0 flex-wrap gap-2">
          {row.needs_attention && (
            <Button type="button" variant="outline" className="min-h-11" onClick={() => open('schedule')}>
              {row.next_check_at ? 'Change next check' : 'Set next check'}
            </Button>
          )}
          {row.can_settle && row.needs_attention && (
            <Button type="button" className="min-h-11" onClick={() => open('settle')}>Confirm payment</Button>
          )}
          {row.settlement_reference && (
            <Button type="button" variant="outline" className="min-h-11" onClick={() => open('undo_settlement')}>Correct payment</Button>
          )}
          {row.can_retract && (
            <Button type="button" variant="outline" className="min-h-11" onClick={() => open('retract_delivery')}>Correct earlier delivery</Button>
          )}
          {row.retracted_at && (
            <Button type="button" variant="outline" className="min-h-11" onClick={() => open('restore_delivery')}>Restore delivery</Button>
          )}
        </fieldset>
      )}
    </>
  );
}

export function PaymentFollowUp({ org, job, open, delivery }: {
  org: string; job: string; open: boolean; delivery?: string | null;
}) {
  const { allowed, online, query, save } = usePaymentFollowUp(org, job);
  const heading = useRef<HTMLHeadingElement>(null);
  const ready = allowed && online && !query.isPending;
  useEffect(() => {
    if (ready && open) {
      heading.current?.focus({ preventScroll: true });
      heading.current?.scrollIntoView?.({ block: 'nearest' });
    }
  }, [ready, open, job, delivery]);

  if (!allowed || (!open && (!online || (!query.data?.length && !query.isError)))) return null;

  // The deep link selects an invoice without exposing its reference or mutable revision.
  const rows = query.data ?? [];
  const selected = open && delivery ? rows.find(row => row.follow_up_id === delivery) : null;
  const ordered = selected ? [selected, ...rows.filter(row => row !== selected)] : rows;

  return (
    <section aria-label="Payment follow-up" data-clarity-mask="true"
      className="min-w-0 space-y-2 rounded-lg border bg-card p-3 text-sm wrap-anywhere sm:p-4">
      <h2 ref={heading} tabIndex={-1} className="flex scroll-mt-32 items-center gap-2 font-semibold">
        <WalletCards aria-hidden className="size-4 text-primary" /> Payment follow-up
      </h2>
      {open && online && ordered[0] && !query.isError && (
        <p className="text-xs text-muted-foreground">{ordered[0].title} · {ordered[0].equipment_name}</p>
      )}
      {!online || query.isError || query.isPending
        ? <OfficeReadStatus subject="payment follow-up" online={online} query={query} />
        : ordered.length ? (
          <>
            {open && delivery && !selected && (
              <p role="alert">The selected invoice is unavailable. Check each delivery reference before making a change.</p>
            )}
            {ordered.map(row => {
              const label = 'Invoice ' + row.delivery_number + ' of ' + row.delivery_count;
              return (
                <article key={row.follow_up_id} aria-label={label} className="space-y-2 not-first:border-t not-first:pt-2">
                  {ordered.length > 1 && <h3 className="font-semibold">{label}{selected === row && ' · Selected'}</h3>}
                  <PaymentDetails row={row} save={save} />
                </article>
              );
            })}
          </>
        ) : <p role="status">No payment follow-up for this job. Check the latest invoice and delivery details.</p>}
    </section>
  );
}
