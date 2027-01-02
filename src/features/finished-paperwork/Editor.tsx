import { EvidenceLink } from '@/features/private-evidence/EvidenceLink';
import { Link } from 'react-router-dom';
import { useFormatTimestamp } from '@/hooks/useFormatTimestamp';
import { useRef, useState } from 'react';
import { AlertCircle, ArrowRight, CheckCircle2, ChevronLeft, Clock3, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SaveStatus } from '@/components/ui/SaveStatus';
import { Textarea } from '@/components/ui/textarea';
import { ApprovalCheck } from '@/features/work-orders/commercial/ApprovalCheck';
import { resolveScope, checkInvoice, commitSlip, exportInvoice, issueStock, reverseStock, reviewInvoice } from './api';
import type { Desk, InvoiceReview, Paper, Slip } from './contract';
import { confirmPayerEvidence, verifiedPayer } from './matching';
import { useSlipDraft } from './useSlipDraft';
import {
  findDuplicate,
  invoiceStatus,
  invoiceAmounts,
  pendingVerificationHelp,
  money,
  movements,
  proposedCharges,
  readiness,
  reasons,
  reviewerName,
  states,
  summarize,
} from './model';
import { DispatchDetails } from './DispatchDetails';
import { ShopEvidence } from './ShopEvidence';
import { Source, Match } from './Intake';
import { Charges } from './Charges';
import { Breakdown, Review } from './Review';
import { ReverseUsage } from './ReverseUsage';

interface Props {
  org: string;
  initial: Slip;
  desk: Desk;
  onSaved: (slip: Slip) => void;
  navigate: (target: 'stack' | 'new' | Slip) => void;
  refresh: () => Promise<Desk>;
}

type ReviewState = { slip: Slip; stockOnly: boolean; invoice?: InvoiceReview; correction?: boolean };

const help: Record<string, string> = {
  'Customer or payer': 'The shop owner can verify the original name and link the billing customer.',
  'Service date': 'Check the dispatch record for the missing service year.',
  'Tax exemption': 'Verify the certificate and QuickBooks tax status before billing.',
  'Verify PO': 'Check the proposed number against the original PO and enter the verified number in billing.',
  'Confirm PO waiver': 'Verify who authorized work without a purchase order.',
  'Resolve billing conflict': 'Choose billable or internal work and record who confirmed the decision.',
  'Confirm time': 'Check start, return travel and breaks. Enter any missing minutes before release.',
  'Missing PO': 'Obtain the purchase order and enter its number in billing.',
  'Signed document': 'Check the signed sheet and record where it is filed.',
  'Parts or stock': 'The stock lead can verify the item, location and prior issue.',
  'Price or approval': 'Confirm the approved rate or limit with the bookkeeper.',
  'Equipment match': 'Check the serial and model against the dispatch record.',
  'Possible duplicate': 'Compare completed visits and any earlier invoice before continuing.',
  'Accounting setup': 'The bookkeeper needs to check the missing QuickBooks setup. Your work is saved.',
  'Percentage base': 'Verify which charges are included in the percentage.',
  'Vendor amount': 'Verify whether the supplier amount covers each piece or the whole order.',
  'Core return': 'Verify the returned part and any credit against a receipt.',
  'Confirm internal work': 'Verify the previous ticket and record service with no customer charge.',
  Other: 'Write the exact missing fact so the reviewer can resolve it.',
};

function billingHold(message: string) {
  if (/including tax against the limit/i.test(message)) return 'Price or approval';
  if (/tax status|tax exemption|verify the exemption/i.test(message)) return 'Tax exemption';
  if (/sales tax|shipping address/i.test(message)) return 'Accounting setup';
}

function HoldPanel({
  paper,
  saved,
  patch,
  owner,
}: {
  paper: Paper;
  saved: Paper;
  patch: (changes: Partial<Paper>) => void;
  owner: string;
}) {
  // Keep release text separate from the autosaved price and review notes.
  const [resolution, setResolution] = useState<Record<string, string>>({});
  const resolutionId = (reason: string) => 'resolve-' + encodeURIComponent(reason);
  const [needNote, setNeedNote] = useState('');
  function change(reason: string, checked: boolean) {
    const releasing = !checked && saved.holds.includes(reason);
    const note = resolution[reason]?.trim();
    if (releasing && (!note || (reason === 'Verify PO' && !paper.po?.trim()))) {
      setNeedNote(reason);
      document.getElementById(resolutionId(reason))?.focus();
      return;
    }
    setNeedNote('');
    setResolution(previous => ({ ...previous, [reason]: '' }));
    patch({
      ...(releasing && {
        reviewNote: [paper.reviewNote?.trim(), `Resolved ${reason} — ${note}`].filter(Boolean).join('\n'),
      }),
      holds: checked ? [...paper.holds, reason] : paper.holds.filter((h) => h !== reason),
      ...(checked && !paper.holdDetails?.[reason]
        ? { holdDetails: { ...paper.holdDetails, [reason]: help[reason] ?? reason } }
        : {}),
    });
  }
  return (
    <details className="rounded-lg border bg-card p-3" open={paper.holds.length > 0 || undefined}>
      <summary className="cursor-pointer text-sm font-medium">
        Set aside for review {paper.holds.length ? '· ' + paper.holds.length : ''}
      </summary>
      <p className="mt-2 text-sm text-muted-foreground">
        Choose what needs checking. {owner || 'The shop owner'} can review it while you continue.
      </p>
      {paper.holds.map((h) => (
        <div className="mt-2 space-y-1 rounded-md bg-muted/60 p-2 text-sm" key={h}>
          <p className="font-medium">
            {h} · {owner}
          </p>
          <p>{help[h]}</p>
          <Textarea
            aria-label={'Details for ' + h}
            value={paper.holdDetails?.[h] ?? ''}
            placeholder="What is missing on this slip?"
            onChange={(e) => patch({ holdDetails: { ...paper.holdDetails, [h]: e.target.value } })}
          />
          {saved.holds.includes(h) && (
            <>
              <label className="block pt-2 font-medium" htmlFor={resolutionId(h)}>What resolved {h}?</label>
              <Textarea
                id={resolutionId(h)}
                value={resolution[h] ?? ''}
                placeholder="Enter evidence, then uncheck the hold to save it."
                onChange={(e) => setResolution({ ...resolution, [h]: e.target.value })}
              />
              {needNote === h && !resolution[h]?.trim() && (
                <p role="alert" className="text-sm text-destructive">
                  {h === 'Verify PO' && !paper.po?.trim() ? 'Enter the verified PO number in billing first.' : 'Enter what resolved this specific issue, then uncheck the hold.'}
                </p>
              )}
            </>
          )}
        </div>
      ))}
      <div className="mt-2 grid gap-1 sm:grid-cols-2 xl:grid-cols-1">
        {[...new Set([...reasons, ...paper.holds])].map((reason) => (
          <label key={reason} className="flex min-h-9 cursor-pointer items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="size-4 shrink-0"
              checked={paper.holds.includes(reason)}
              onChange={(e) => change(reason, e.target.checked)}
            />
            {reason === 'Service date' ? 'Service date needs checking' : reason}
          </label>
        ))}
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        Each checked reason blocks invoicing. Enter evidence for each saved hold, then uncheck it to release it.
      </p>
    </details>
  );
}

function Receipt({
  slip,
  desk,
  busy,
  check,
  uncertain,
}: {
  slip: Slip;
  desk: Desk;
  busy: boolean;
  check: () => void;
  uncertain: boolean;
}) {
  const { formatDateTime } = useFormatTimestamp();
  const waiting = uncertain || slip.state === 'pending' || slip.state === 'check';
  const inv = slip.invoice;
  const paymentStatus = inv && invoiceStatus(inv);
  const amounts = inv && invoiceAmounts(inv);
  const unverified = inv && !amounts?.checked && !amounts?.pending;
  const attention = amounts?.zeroTax || amounts?.changed || unverified || paymentStatus === 'Check in QuickBooks';
  const Status = waiting ? Clock3 : attention ? AlertCircle : CheckCircle2;
  return (
    <article className="mx-auto max-w-2xl space-y-4 rounded-xl border bg-card p-4 sm:p-6">
      <header className="flex items-start gap-3">
        <Status className="mt-1 size-5 shrink-0" aria-hidden />
        <div>
          <h2 className="text-lg font-semibold">{waiting ? 'Check the original request' : states[slip.state]}</h2>
          {waiting && (
            <p className="text-sm">Confirmation is missing. Check the original instead of posting again.</p>
          )}
          {inv && (
            <p className="text-sm">
              QuickBooks · {inv.environment} · Company ID {inv.realmId} · Invoice {inv.number || inv.id}
            </p>
          )}
        </div>
      </header>
      {inv && (
        <div
          className={
            'space-y-1 rounded-lg border p-3 ' +
            (attention ? 'border-warning bg-warning/10' : 'border-success/50 bg-success/5')
          }
        >
          {attention && (
            <div role="alert" className="space-y-1 border-b border-warning pb-2 mb-2">
              {amounts?.zeroTax && (
                <p className="font-semibold">
                  Check sales tax · This invoice has taxable lines and shows $0.00 tax.
                </p>
              )}
              {amounts?.changed && <p className="font-semibold">The QuickBooks amounts changed after creation.</p>}
              {unverified && <p>The latest check could not verify the current amounts.</p>}
              <p>
                Have the bookkeeper check the original QuickBooks invoice before delivery or collection. Do not
                create another invoice.
              </p>
            </div>
          )}
          <p className="text-base font-semibold">
            At creation · {money(inv.totalCents)} including {money(inv.taxCents)} tax
          </p>
          {!waiting && amounts?.pending && (
            <div role="status" className="text-sm">
              <p className="font-semibold">Pending QuickBooks verification</p>
              <p>{pendingVerificationHelp}</p>
            </div>
          )}
          {amounts?.checked && (
            <div role="status">
              <p className="text-base font-semibold">
                Last verified · {money(amounts.checked.total)} including {money(amounts.checked.tax)} tax
              </p>
              <p className="text-xs">Amounts checked {formatDateTime(amounts.checked.at)}</p>
            </div>
          )}
          <p className="text-sm">
            {paymentStatus}
            {inv.payer && ' · ' + inv.payer}
            {inv.balanceCents != null && ' · Balance ' + money(inv.balanceCents)}
          </p>
          {inv.sentAt && <p className="text-sm">Sent {formatDateTime(inv.sentAt)}</p>}
          {paymentStatus === 'Paid' && inv.paidAt && <p className="text-sm">Paid {formatDateTime(inv.paidAt)}</p>}
          {!amounts?.checked && !amounts?.pending && inv.lastCheck && (
            <p className="text-xs">QuickBooks checked status only · {formatDateTime(inv.lastCheck)}</p>
          )}
          {inv.lastChange && <p className="text-xs">Last change {formatDateTime(inv.lastChange)}</p>}
        </div>
      )}
      {!inv && !waiting && <p>No new customer invoice. No email sent.</p>}
      {slip.workOrderId && (
        <p className="text-sm">Service recorded ·{' '}
          <Link className="text-primary underline" to={`/dashboard/work-orders/${slip.workOrderId}`}>
            Open work order WO-{slip.workOrderId.slice(0, 8).toUpperCase()}
          </Link>
        </p>
      )}
      <Breakdown slip={slip} desk={desk} />
      {waiting && (
        <Button disabled={busy} onClick={check}>
          <RefreshCw />
          {busy ? 'Checking…' : 'Check original request'}
        </Button>
      )}
    </article>
  );
}

export function Editor({ org, initial, desk, onSaved, navigate, refresh }: Props) {
  const {
    slip,
    patch,
    dirty,
    flush,
    error,
    replace,
    saved: savedPaper,
  } = useSlipDraft(org, initial, onSaved);
  const [message, setMessage] = useState('');
  const [confirmedEvidence, setConfirmedEvidence] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [review, setReview] = useState<ReviewState>();

  const lock = useRef(false);
  const paper = slip.paper;
  const duplicate = findDuplicate(desk.slips, slip.id, paper.reference, paper.workOrderId);
  const frozen = !!slip.workOrderId;
  const editable = !uncertain && (slip.state === 'draft' || slip.state === 'held' || slip.state === 'ready');
  const held = paper.holds.length > 0;
  const totals = summarize(paper);
  const errors = readiness(slip, desk);
  const stockErrors = readiness(slip, desk, true);
  const pendingStock = movements(slip, desk).some((m) => !m.recorded);
  const owner = reviewerName(desk, slip);
  const recorded = slip.state === 'ready';
  const canEditBilling =
    editable &&
    slip.revision > 0 &&
    (!recorded || !!slip.workOrderId) &&
    paper.disposition === 'invoice' &&
    (desk.admin || !!desk.grant?.invoice);
  const payerConfirmed = !!confirmedEvidence && confirmedEvidence === paper.matchEvidence;
  const payerWarning = /connected payer or company changed/i;
  const showPayerHelp = !recorded && canEditBilling && (payerWarning.test(message) || payerWarning.test(slip.failure ?? ''));
  const billingProblem = message || slip.failure || '';
  const taxHold = !recorded && canEditBilling && !error ? billingHold(billingProblem) : undefined;

  async function run(fn: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setMessage('');
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Check your connection and try again.');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  function invalidAmount() {
    const invalid = document.querySelector<HTMLInputElement>('#paperwork-entry input[aria-invalid="true"]');
    invalid?.focus();
    return !!invalid;
  }
  function go(target: 'new' | 'stack') {
    if (invalidAmount()) return;
    void run(async () => {
      await flush();
      navigate(target);
    });
  }
  function reconfirm() {
    const selected = verifiedPayer(desk, paper);
    if (!canEditBilling || !selected || invalidAmount()) return;
    void run(async () => {
      setConfirmedEvidence(undefined);
      const saved = await flush();
      const fresh = await refresh();
      const payer = verifiedPayer(fresh, saved.paper);
      if (
        !payer?.payer ||
        payer.id !== selected.id ||
        payer.payer !== selected.payer ||
        payer.name !== selected.name ||
        (!fresh.admin && !fresh.grant?.invoice)
      ) {
        throw new Error('The customer link changed. Check the current team and payer before confirming again.');
      }
      const matchEvidence = confirmPayerEvidence(saved.paper, payer.payer, saved.revision);
      patch({ matchEvidence });
      await flush();
      setConfirmedEvidence(matchEvidence);
    });
  }
  function prepare(stockOnly: boolean) {
    if (invalidAmount()) return;
    void run(async () => {
      const saved = await flush();
      const problems = readiness(saved, desk, stockOnly);
      if (problems.length) throw new Error(problems[0]);
      try {
        const invoice =
          !stockOnly && saved.paper.disposition === 'invoice' ? await reviewInvoice(org, saved) : undefined;
        setReview({ slip: saved, stockOnly, invoice });
      } catch (cause) {
        setConfirmedEvidence(undefined);
        // The server records a specific setup failure on the slip for the next shift.
        await reloadOriginal(saved).catch(() => undefined);
        throw cause;
      }
    });
  }
  function prepareCorrection() {
    void run(async () => {
      const saved = await flush();
      if (saved.state !== 'held' || !saved.moves?.length)
        throw new Error('Check the original recorded usage first.');
      setReview({ slip: saved, stockOnly: true, correction: true });
    });
  }
  function correct(reason: string) {
    if (!review?.correction) return;
    void run(async () => {
      try {
        const updated = await reverseStock(org, review.slip, reason);
        replace(updated);
        await refresh().catch(() =>
          setMessage('Usage reversed. Refresh the stack before recording corrected counts.'),
        );
      } catch (e) {
        setUncertain(true);
        throw e;
      } finally {
        setReview(undefined);
      }
    });
  }
  async function reloadOriginal(original: Slip) {
    const fresh = await refresh();
    const found = fresh.slips.find((s) => s.id === original.id);
    if (!found) throw new Error('This slip is unavailable. Check your access and the original paper number.');
    replace(found);
    return found;
  }
  function confirm() {
    if (!review) return;
    void run(async () => {
      try {
        const saved = review.stockOnly
          ? await issueStock(org, review.slip)
          : review.invoice
            ? await exportInvoice(org, review.slip, review.invoice.fingerprint)
            : await commitSlip(org, review.slip);
        replace(saved);
        await refresh().catch(() => setMessage('Saved. Refresh the stack before starting the next slip.'));
      } catch (e) {
        setUncertain(true);
        throw e;
      } finally {
        setReview(undefined);
      }
    });
  }
  function check() {
    void run(async () => {
      const current = await reloadOriginal(slip);
      if (current.state === 'pending' || current.state === 'check') {
        const result = await checkInvoice(org, current);
        replace(result);
        if (result.state === 'pending' || result.state === 'check')
          setMessage('Still waiting for a verified invoice. You can continue with the stack.');
      } else if (current.state === 'draft' || current.state === 'held' || current.state === 'ready') {
        setMessage(
          'The server returned the saved paper. Review its status and any recorded usage before continuing.',
        );
      }
      setUncertain(false);
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button variant="outline" size="sm" disabled={busy} onClick={() => go('stack')}>
          <ChevronLeft />
          My stack ({desk.slips.length})
        </Button>
        {editable ? (
          <div className="flex flex-wrap items-center gap-2">
            {dirty || slip.revision > 0 ? (
              <SaveStatus status={error ? 'error' : dirty ? 'saving' : 'saved'} />
            ) : (
              <span className="text-sm text-muted-foreground">New slip</span>
            )}
            <Button
              variant="ghost"
              size="sm"
              onClick={() => document.getElementById('paperwork-charges')?.scrollIntoView({ block: 'start' })}
            >
              Go to charges
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="xl:hidden"
              onClick={() => document.getElementById('paperwork-review')?.scrollIntoView({ block: 'start' })}
            >
              Review & holds
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={busy || (!dirty && slip.revision === 0)}
              onClick={() => go('new')}
            >
              Save & next
            </Button>
          </div>
        ) : (
          <Button disabled={busy} onClick={() => go('new')}>
            Next slip <ArrowRight />
          </Button>
        )}
      </div>
      {showPayerHelp && !payerConfirmed && (
        <div className="space-y-2 rounded-lg border border-warning bg-warning/10 p-3 text-sm">
          <p>
            Check the current billing customer in step 2, then select Reconfirm payer. If no linked payer is
            available, {desk.admin ? 'verify the customer in Shop setup.' : 'ask the shop owner to verify the customer.'}
          </p>
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => document.getElementById('paperwork-match')?.scrollIntoView({ block: 'start' })}
          >
            Check payer in step 2
          </Button>
        </div>
      )}
      {slip.failure && !(payerConfirmed && payerWarning.test(slip.failure)) && (
        <div className="space-y-1 rounded-lg border border-warning bg-warning/10 p-3 text-sm">
          <p className="font-semibold">Saved · {owner} can check this issue</p>
          <p>{slip.failure}</p>
          {!!slip.moves?.length && (
            <p>Stock is recorded. Reviewing billing again leaves those counts unchanged.</p>
          )}
        </div>
      )}
      {(message || error) && (
        <div
          role="alert"
          className="space-y-2 rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm"
        >
          <p className="break-words">{error || message}</p>
          {error && (
            <div className="flex flex-wrap gap-2">
              <Button
                disabled={busy}
                size="sm"
                variant="outline"
                onClick={() =>
                  void run(async () => {
                    await flush();
                  })
                }
              >
                Retry save
              </Button>
              <Button
                disabled={busy}
                size="sm"
                variant="outline"
                onClick={() => {
                  if (window.confirm('Discard unsaved changes and reload the stack?'))
                    void run(async () => {
                      await refresh();
                      navigate('stack');
                    });
                }}
              >
                Discard unsaved changes
              </Button>
            </div>
          )}
        </div>
      )}
      {duplicate && (
        <div className="rounded-lg border border-warning bg-warning/10 p-3 text-sm">
          {duplicate.paper.reference || 'This completed visit'} is already in the stack. {states[duplicate.state]}{' '}
          · {duplicate.paper.customer}
          <Button
            variant="link"
            disabled={busy}
            onClick={() => {
              if (!dirty || window.confirm('Discard unsaved changes and open the existing slip?')) {
                navigate(duplicate);
              }
            }}
          >
            Open original
          </Button>
        </div>
      )}
      {!editable ? (
        <Receipt
          slip={slip.state === 'posted' && initial.state === 'posted' ? initial : slip}
          desk={desk}
          busy={busy}
          uncertain={uncertain}
          check={check}
        />
      ) : (
        <fieldset
          id="paperwork-entry"
          disabled={busy || !!review}
          className="grid min-w-0 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_19rem]"
        >
          <div className="min-w-0 space-y-4">
            {recorded && <div className="space-y-2 rounded-lg border p-4 text-sm">
              <p>The visit and charges are recorded. You can review billing without recording stock again.</p>
              {slip.workOrderId && <Link className="text-primary underline"
                to={`/dashboard/work-orders/${slip.workOrderId}`}>Open work order</Link>}
              {canEditBilling && (verifiedPayer(desk, paper) ? (
                <div className="space-y-2">
                  <p>Check that {paper.customer} should be billed to <strong>{verifiedPayer(desk, paper)?.payer}</strong>.</p>
                  {payerConfirmed && <p role="status">Payer saved. Review the invoice to check the company and total.</p>}
                  <Button variant="outline" onClick={reconfirm} disabled={payerConfirmed}>Reconfirm payer</Button>
                </div>
              ) : <p>{desk.admin ? 'Verify' : 'Ask the shop owner to verify'} the customer match and QuickBooks link in Shop setup.</p>)}
            </div>}
            <fieldset disabled={recorded} className="min-w-0 space-y-4">
            <ShopEvidence desk={desk} paper={paper} />
            <DispatchDetails {...{ desk, paper, frozen, patch }} />
            <Source {...{ desk, paper, patch, frozen, duplicate }} />
            <Match
              {...{ desk, paper, patch, frozen, payerConfirmed }}
              reconfirm={!recorded && canEditBilling ? reconfirm : undefined}
            />
            <Charges {...{ desk, slip, patch }} />
            </fieldset>
            {desk.admin && slip.revision > 0 && !dirty && !busy && !review && (
              <EvidenceLink org={org} context={{ subject: 'paper', subjectId: slip.id }} />
            )}
            {paper.disposition === 'invoice' && paper.workOrderId && canEditBilling && (
              dirty ? <p className="text-sm text-muted-foreground">Save the visit to check repair approval.</p>
              : slip.approval && (
                <div className="space-y-2">
                  <ApprovalCheck key={slip.approval.key} approval={slip.approval}
                    charges={proposedCharges(paper)} busy={busy}
                    onResolve={desk.admin ? evidence => void run(async () => {
                      replace(await resolveScope(org, slip, evidence));
                    }) : undefined} />
                  {!recorded && slip.approval.state === 'review' && !paper.holds.includes('Price or approval') && (
                    <Button type="button" variant="outline" size="sm"
                      onClick={() => patch({ holds: [...paper.holds, 'Price or approval'] })}>
                      Set aside for price or approval
                    </Button>
                  )}
                </div>
              )
            )}
          </div>
          <aside
            id="paperwork-review"
            className="min-w-0 scroll-mt-20 space-y-3 xl:sticky xl:top-20 xl:max-h-[calc(100dvh-6rem)] xl:overflow-y-auto"
          >
            <div className="space-y-3 rounded-xl border bg-card p-4">
              <h2 className="break-words font-semibold">{paper.reference || 'Current paper'}</h2>
              <p className="flex items-center justify-between gap-2 text-sm">
                {totals.missing ? 'Priced lines' : 'New charges'}
                <strong className="text-lg">{money(totals.cents)}</strong>
              </p>
              <p className="text-sm text-muted-foreground">
                {paper.lines.length} {paper.lines.length === 1 ? 'line' : 'lines'} · {slip.moves?.length ?? 0}{' '}
                stock {slip.moves?.length === 1 ? 'movement' : 'movements'} recorded
              </p>
              {errors.length > 0 ? (
                <div className="rounded-lg bg-muted/60 p-3 text-sm">
                  <h3 className="flex items-center gap-1.5 font-medium">
                    <AlertCircle size={15} />
                    Before review
                  </h3>
                  <ul className="ml-4 mt-2 list-disc space-y-1">
                    {errors.slice(0, 5).map((err) => (
                      <li key={err}>{err}</li>
                    ))}
                  </ul>
                </div>
              ) : (
                <p className="text-sm">Review the customer, quantities and totals before confirming.</p>
              )}
              {error && (
                <p role="alert" className="break-words text-sm text-destructive">
                  {error}
                </p>
              )}
              {taxHold ? (
                <div className="space-y-2 rounded-md border border-warning bg-warning/10 p-3 text-sm">
                  <strong>
                    {taxHold} · {owner}
                  </strong>
                  <p className="break-words">{billingProblem}</p>
                  {paper.holds.includes(taxHold) ? (
                    <p>
                      Keep this hold until the bookkeeper confirms the correction. Record the evidence before
                      clearing it.
                    </p>
                  ) : (
                    <>
                      <p>Save this reason with the paper for review. The hold leaves stock unchanged.</p>
                      <Button
                        className="h-auto w-full whitespace-normal"
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          const existing = paper.holdDetails?.[taxHold];
                          patch({
                            holds: [...paper.holds, taxHold],
                            holdDetails: {
                              ...paper.holdDetails,
                              [taxHold]:
                                existing && !existing.includes(billingProblem)
                                  ? existing + '\n' + billingProblem
                                  : existing || billingProblem,
                            },
                          });
                        }}
                      >
                        Hold for {owner}
                      </Button>
                    </>
                  )}
                </div>
              ) : (
                message && !error && <p className="break-words text-sm text-destructive">{message}</p>
              )}
              {paper.disposition === 'invoice' && !!slip.moves?.length && (
                <p className="text-sm">Billing only · Usage is already recorded. No more stock will be taken.</p>
              )}
              <Button className="w-full" disabled={!!errors.length} onClick={() => prepare(false)}>
                {busy
                  ? 'Working…'
                  : paper.disposition === 'invoice'
                    ? slip.moves?.length
                      ? 'Review billing only'
                      : 'Review invoice'
                    : 'Review usage and service'}
              </Button>
              <Button
                variant="outline"
                className="w-full"
                disabled={!dirty && !slip.revision}
                onClick={() => go('new')}
              >
                {recorded ? 'Next slip' : held ? 'Set aside & next' : 'Save draft & next'}
              </Button>
            </div>
            {!recorded && <HoldPanel paper={paper} saved={savedPaper} patch={patch} owner={owner} />}
            {!!slip.corrections?.length && !slip.moves?.length && (
              <p role="status" className="rounded-md border p-3 text-sm">
                Stock usage reversed. Check each part and review the corrected quantities before recording them.
              </p>
            )}
            {held && slip.state === 'held' && !!slip.moves?.length && (desk.admin || desk.grant?.issueStock) && (
              <Button variant="outline" className="w-full" onClick={prepareCorrection}>
                Correct recorded stock
              </Button>
            )}
            {!recorded && held && pendingStock && (
              <div className="space-y-2 rounded-lg border bg-card p-3">
                <p className="text-sm">Billing can wait. Record only verified stock usage.</p>
                {stockErrors.length > 0 && <p className="text-sm text-muted-foreground">{stockErrors[0]}</p>}
                <Button
                  className="w-full"
                  variant="outline"
                  disabled={!!stockErrors.length}
                  onClick={() => prepare(true)}
                >
                  Review stock only
                </Button>
              </div>
            )}
          </aside>
        </fieldset>
      )}
      {review?.correction ? (
        <ReverseUsage
          slip={review.slip}
          desk={desk}
          busy={busy}
          close={() => setReview(undefined)}
          confirm={correct}
        />
      ) : (
        review && (
          <Review desk={desk} {...review} busy={busy} close={() => setReview(undefined)} confirm={confirm} />
        )
      )}
    </div>
  );
}
