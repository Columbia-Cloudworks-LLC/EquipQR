import { StockHistory } from './StockHistory';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { type Desk, type InvoiceReview, type Slip, lineCents } from './contract';
import { isTime, money, movements, summarize } from './model';

type SummaryProps = { slip: Slip; desk: Desk; stockOnly?: boolean };

export function Breakdown({ slip, desk, stockOnly }: SummaryProps) {
  const p = slip.paper;
  const team = desk.teams.find((t) => t.id === p.teamId);
  const machine = desk.equipment.find((e) => e.id === p.equipmentId) ?? p.newEquipment;
  const invoice = p.disposition === 'invoice';
  const changes = movements(slip, desk);
  return (
    <div className="space-y-3 text-sm">
      <div className="rounded-lg border p-3">
        <p className="font-semibold">
          {p.reference} · {p.customer}
        </p>
        <p>
          {team?.name} · {machine?.name} · {machine?.serial}
        </p>
        {p.newEquipment && !slip.workOrderId && (
          <p>
            Add machine · {p.newEquipment.manufacturer} {p.newEquipment.model} · {p.newEquipment.location}
          </p>
        )}
        <p>
          Service {p.serviceDate} {p.po && '· PO ' + p.po}
        </p>
        {p.author && <p>Written by {p.author}</p>}
        <p>Performed by {p.performerName?.trim() || desk.members.find((m) => m.id === p.performerId)?.name || 'Unknown'}
          {p.performerName?.trim() && ' · As written on paper'}</p>
        {p.meter != null && (
          <p>
            Meter {p.approximate && 'about '}
            {p.meter}
          </p>
        )}
        {p.disposition === 'billed' && <p>Already billed · {p.related}</p>}
        {p.disposition === 'internal' && <p>Internal or warranty · No customer charge</p>}
        {invoice && !stockOnly && (
          <>
            <p>
              Invoice {p.invoiceDate} · Due {p.dueDate}
            </p>
            {p.approvedCents != null && <p>Approved before tax · {money(p.approvedCents)}</p>}
            {p.ceilingCents != null && (
              <p>
                {p.ceilingIncludesTax === false ? 'Limit before tax' : 'Limit including tax'} ·{' '}
                {money(p.ceilingCents)}
              </p>
            )}
          </>
        )}
        {p.reviewNote && <p className="break-words">Approval or review evidence · {p.reviewNote}</p>}
        {p.notes && (
          <details className="mt-2">
            <summary className="cursor-pointer font-medium">Service and parts notes</summary>
            <p className="mt-1 whitespace-pre-wrap break-words">{p.notes}</p>
          </details>
        )}
      </div>
      {!stockOnly && (
        <div className="divide-y">
          {p.lines.map((l) => (
            <div key={l.id} className="flex items-center justify-between gap-3 py-2">
              <div className="min-w-0 break-words">
                <p>{l.description}</p>
                <p className="text-xs text-muted-foreground">
                  {l.quantity} {isTime(l.kind) ? 'minutes' : l.unit}
                  {l.usage === 'restock'
                    ? ' · Restock request only'
                    : l.waived
                      ? ' · Waived'
                      : invoice &&
                        l.priceCents != null &&
                        ' · ' +
                          money(l.priceCents) +
                          (isTime(l.kind) ? '/hour' : '/unit') +
                          (l.priceSource === 'shop' ? ' · Shop rate' : ' · Paper price')}
                  {l.usage === 'prior' && ' · Already taken · ' + l.source + ' · ' + l.priorId?.slice(0, 8)}
                  {l.usage === 'outside' && ' · ' + (l.source || 'Outside purchase')}
                  {l.percentBps != null && ' · ' + l.percentBps / 100 + '% of ' + l.base}
                  {l.kind === 'credit' && ' · ' + l.evidence}
                </p>
                {l.includedPieces && l.includedPieces !== l.description && (
                  <p className="text-xs">Included · {l.includedPieces}</p>
                )}
              </div>
              <strong className="tabular-nums">{money(invoice ? lineCents(l) : 0)}</strong>
            </div>
          ))}
          <div className="flex items-center justify-between gap-2 py-2 font-semibold">
            <span>{invoice ? 'Subtotal before tax' : 'New customer charges'}</span>
            <span>{money(summarize(p).cents)}</span>
          </div>
        </div>
      )}
      <div className="space-y-2 rounded-lg bg-muted/60 p-3">
        <p className="font-semibold">Inventory</p>
        {!changes.length && <p>No stock changes.</p>}
        {changes.map(({ line, item, rule, before, after, recorded }) => (
          <p key={line.id} className="break-words">
            {line.quantity} {line.unit} · {item?.sku || line.description} ·{' '}
            {item?.location || line.source || 'Stock'} ·{' '}
            <strong>
              {before} → {after} {rule?.countUnit}
            </strong>
            {recorded ? ' · Recorded' : ' · Proposed'}
          </p>
        ))}
      </div>
      <StockHistory slip={slip} desk={desk} />
    </div>
  );
}

type ConfirmProps = SummaryProps & {
  invoice?: InvoiceReview;
  busy: boolean;
  close: () => void;
  confirm: () => void;
};
export function Review({ slip, desk, stockOnly, invoice: review, busy, close, confirm }: ConfirmProps) {
  const action = stockOnly
    ? 'Record verified usage'
    : review
      ? movements(slip, desk).some((m) => !m.recorded)
        ? 'Create unsent invoice & record usage'
        : 'Create unsent invoice'
      : 'Record service and usage';
  const conflict = review && review.subtotalCents !== summarize(slip.paper).cents;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
    >
      <DialogContent size="lg" data-clarity-mask="true" className="max-w-[calc(100vw-1rem)] sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{stockOnly ? 'Review stock usage' : 'Review finished paperwork'}</DialogTitle>
          <DialogDescription>
            {stockOnly
              ? 'This records the service and stock. Billing stays on hold.'
              : review
                ? 'QuickBooks will record an invoice. No email will be sent and no payment will be taken.'
                : 'This records service and any parts used. No QuickBooks invoice will be created.'}
          </DialogDescription>
        </DialogHeader>
        {review && (
          <div className="space-y-1 rounded-lg bg-primary/10 p-3 text-sm">
            <p>
              Bill to <strong>{review.payer}</strong>
            </p>
            <p>
              QuickBooks · {review.company} · <strong>{review.environment}</strong>
            </p>
            <p>Company ID {review.realmId}</p>
            <p className="break-words">Tax status · {review.taxStatus}</p>
            {review.taxCents != null ? (
              <p>Tax · {money(review.taxCents)}</p>
            ) : (
              <p>Check the final tax and total on the QuickBooks receipt before sending.</p>
            )}
            {review.totalCents != null && <p>Expected total · {money(review.totalCents)}</p>}
            {!!slip.moves?.length && <strong>Billing only. Recorded stock stays unchanged.</strong>}
          </div>
        )}
        {review && (
          <section className="space-y-2 rounded-lg border p-3 text-sm" aria-label="Customer invoice text">
            <h3 className="font-semibold">What the customer will see</h3>
            <p className="break-words">{review.customerMemo}</p>
            <details>
              <summary className="cursor-pointer font-medium">
                Printed descriptions · {review.descriptions.length}
              </summary>
              <ol className="mt-1 list-decimal space-y-1 break-words pl-5">
                {review.descriptions.map((line) => <li key={line.id}>{line.description}</li>)}
              </ol>
            </details>
            <p className="text-xs text-muted-foreground">
              QuickBooks controls payment fees. Check PDF view and Payor view before sending.
            </p>
          </section>
        )}
        <Breakdown slip={slip} desk={desk} stockOnly={stockOnly} />
        {conflict && <p role="alert">The reviewed total changed. Return to the slip and check pricing.</p>}
        <div className="flex flex-wrap-reverse justify-end gap-2">
          <Button variant="outline" disabled={busy} onClick={close}>
            Back to slip
          </Button>
          <Button className="h-auto whitespace-normal" disabled={busy || conflict} onClick={confirm}>
            {busy ? 'Working…' : action}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
