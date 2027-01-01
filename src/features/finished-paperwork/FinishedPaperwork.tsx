import { isSingleUserShop } from '@/utils/singleUserShop';
import { useIsMobile } from '@/hooks/use-mobile';
import { type ComponentProps, useCallback, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { confirmSettingsNavigation } from '@/components/settings/useSettingsDraft';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { ClipboardList, Plus, RefreshCw, Settings2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import PageHeader from '@/components/layout/PageHeader';
import Page from '@/components/layout/Page';
import { useOrganization } from '@/contexts/OrganizationContext';
import { useUser } from '@/contexts/useUser';
import { getDesk } from './api';
import { usePaperworkAccess } from './usePaperworkAccess';
import type { Desk, Slip } from './contract';
import { Editor } from './Editor';
import { Setup } from './Setup';
import { PaperImport } from './PaperImport';
import { StackActions } from './StackActions';
import {
  newSlip,
  normalize,
  money,
  invoiceStatus,
  invoiceAmounts,
  awaitingVerification,
  batchInProgress,
  pendingVerificationHelp,
  reviewerName,
  states,
  readiness,
  summarize,
} from './model';

type Destination = 'new' | 'stack' | Slip;
// Keep the current queue while opening paperwork. Search text stays out of URLs and storage.
function useStackFilters() {
  const [search, setSearch] = useState('');
  const [group, setGroup] = useState('All');
  return { search, setSearch, group, setGroup };
}

function matchesSearch(s: Slip, term: string) {
  return (
    !term ||
    normalize(
      [
        s.paper.reference,
        s.paper.customer,
        s.paper.equipment,
        s.paper.serial,
        s.paper.po,
        s.paper.author,
        s.paper.related,
        s.paper.notes,
        s.failure,
        ...Object.values(s.paper.holdDetails ?? {}),
        s.invoice?.number,
        ...s.paper.holds,
      ].join(' '),
    ).includes(term)
  );
}

function Stack({
  desk,
  open,
  filters,
  ...actions
}: ComponentProps<typeof StackActions> & {
  open: (to: Destination) => void;
  filters: ReturnType<typeof useStackFilters>;
}) {
  const { search, setSearch, group, setGroup } = filters;
  const mobile = useIsMobile();
  const [expanded, setExpanded] = useState(false);
  const term = normalize(search);
  const filtered = !!term || group !== 'All';
  const matching = desk.slips.filter((s) => matchesSearch(s, term));
  const ready = matching.filter(
    (s) => (s.state === 'draft' || s.state === 'ready') && !readiness(s, desk).length,
  );
  const groups = {
    All: matching,
    'Draft slips': matching.filter((s) => s.state === 'draft' || s.state === 'ready'),
    'Slips ready to review': ready,
    'Stock recorded': matching.filter(
      (s) => s.moves?.length && !['posted', 'internal', 'billed'].includes(s.state),
    ),
    Held: matching.filter((s) => s.state === 'held'),
    Checking: matching.filter((s) => s.state === 'check' || s.state === 'pending'),
    Finished: matching.filter((s) => ['billed', 'internal', 'posted'].includes(s.state)),
    'Changed invoices': matching.filter(
      (s) => s.state === 'posted' && s.invoice && invoiceAmounts(s.invoice).changed,
    ),
  };
  const visible = groups[group as keyof typeof groups];
  const posted = visible.filter((s) => s.state === 'posted' && s.invoice);
  let changed = 0;
  let pending = 0;
  let verifiedCount = 0;
  let verifiedTotal = 0;
  let verifiedTax = 0;
  for (const slip of posted) {
    if (!slip.invoice) continue;
    const amounts = invoiceAmounts(slip.invoice);
    if (amounts.pending) pending++;
    if (!amounts.checked) continue;
    verifiedCount++;
    verifiedTotal += amounts.checked.total;
    verifiedTax += amounts.checked.tax;
    if (amounts.changed) changed++;
  }
  const unverified = posted.length - verifiedCount - pending;
  return (
    <div className="space-y-4">
      {mobile && (
        <Button variant="outline" className="w-full justify-between" aria-expanded={expanded}
          aria-controls="paperwork-totals" onClick={() => setExpanded(!expanded)}>
          {expanded ? 'Hide totals' : 'Show totals'}
          <span className="text-xs text-muted-foreground">
            {visible.length} {visible.length === 1 ? 'paper' : 'papers'} · {posted.length} invoiced
          </span>
        </Button>
      )}
      <section
        id="paperwork-totals"
        hidden={mobile && !expanded}
        aria-label="Paperwork totals"
        className="grid grid-cols-2 gap-3 rounded-xl border bg-card p-4 text-sm lg:grid-cols-4"
      >
        <div className="col-span-full flex flex-wrap items-center justify-between gap-2">
          <p role="status" className="text-muted-foreground">
            {filtered ? (
              <strong className="text-foreground">
                Filtered totals · {visible.length} of {desk.slips.length} papers
              </strong>
            ) : (
              'All dates · Includes previous shifts'
            )}
            {' · Invoice totals include tax'}
          </p>
          {filtered && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setSearch('');
                setGroup('All');
              }}
            >
              Clear filters
            </Button>
          )}
        </div>
        <div>
          Saved papers<p className="text-xl font-semibold">{visible.length}</p>
        </div>
        <div>
          Invoices created<p className="text-xl font-semibold">{posted.length}</p>
        </div>
        <div>
          Invoiced at creation
          <p className="text-xl font-semibold">
            {money(posted.reduce((n, s) => n + (s.invoice?.totalCents ?? 0), 0))}
          </p>
          {posted.length > 0 && (
            <span className="text-muted-foreground">
              Includes {money(posted.reduce((n, s) => n + (s.invoice?.taxCents ?? 0), 0))} tax
            </span>
          )}
        </div>
        <div>
          Stock movements
          <p className="text-xl font-semibold">{visible.reduce((n, s) => n + (s.moves?.length ?? 0), 0)}</p>
        </div>
        {posted.length > 0 && (
          <div role="status" aria-atomic="true" className="col-span-full space-y-1 border-t pt-2 tabular-nums">
            <p className="font-semibold">
              QuickBooks amounts · {verifiedCount} of {posted.length} verified
              {pending > 0 && ' · ' + pending + ' pending'}
              {unverified > 0 && ' · ' + unverified + (unverified === 1 ? ' invoice amount unverified' : ' invoice amounts unverified')}
            </p>
            {verifiedCount > 0 && (
              <p>
                {verifiedCount === posted.length ? 'Last verified total' : 'Verified subtotal'} ·{' '}
                <strong>{money(verifiedTotal)}</strong> including {money(verifiedTax)} tax · {changed} changed
              </p>
            )}
            {pending > 0 && <p className="text-muted-foreground">{pendingVerificationHelp}</p>}
          </div>
        )}
      </section>
      <div className="flex flex-wrap items-center justify-between gap-3">
        {mobile ? (
          <select aria-label="Filter paperwork by status" className="h-11 w-full rounded-md border bg-background px-3 text-sm"
            value={group} onChange={e => setGroup(e.target.value)}>
            {Object.entries(groups).map(([key, rows]) => (
              <option key={key} value={key}>{key} · {rows.length}</option>
            ))}
          </select>
        ) : <div className="flex flex-wrap gap-1">
          {Object.entries(groups).map(([key, rows]) => (
            <Button
              key={key}
              size="sm"
              variant={group === key ? 'secondary' : 'ghost'}
              aria-pressed={group === key}
              onClick={() => setGroup(key)}
            >
              {key} · {rows.length}
            </Button>
          ))}
        </div>}
        <Input
          type="search"
          className="sm:max-w-xs"
          aria-label="Search paperwork"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Paper, customer, machine or PO"
        />
      </div>
      {mobile && filtered && !expanded && (
        <Button variant="outline" onClick={() => { setSearch(''); setGroup('All'); }}>Clear filters</Button>
      )}
      <StackActions {...actions} desk={{ ...desk, slips: visible }} />
      {visible.length ? (
        <div className="divide-y rounded-xl border bg-card">
          {visible.map((s) => {
            const p = s.paper;
            const amounts = s.invoice && invoiceAmounts(s.invoice);
            return (
              <button
                key={s.id}
                type="button"
                className="grid w-full gap-2 break-words p-4 text-left text-sm hover:bg-muted/60 sm:grid-cols-2 lg:grid-cols-[1.1fr_1.3fr_1.2fr_1fr]"
                onClick={() => open(s)}
              >
                <span className="min-w-0">
                  <strong className="block">{p.reference || 'Missing paper number'}</strong>
                  {p.customer || 'Customer unknown'}
                  {!p.reference && p.notes && (
                    <span className="block truncate text-muted-foreground">{p.notes}</span>
                  )}
                </span>
                <span className="min-w-0">
                  {p.equipment || p.serial || 'Machine unmatched'}
                  <span className="block text-muted-foreground">
                    {p.serviceDate || 'Date unknown'} · {s.workOrderId ? 'Service recorded' : 'Draft service'}
                  </span>
                </span>
                <span className="min-w-0">
                  <strong>{ready.includes(s) ? 'Ready to review' : states[s.state]}</strong>
                  {s.approval?.state === 'review' && <span className="block font-medium">Review repair approval</span>}
                  {s.failure && <span className="block text-destructive">{s.failure}</span>}
                  {p.holds.map(
                    (h) =>
                      p.holdDetails?.[h] && (
                        <span key={h} className="block">
                          {p.holdDetails[h]}
                        </span>
                      ),
                  )}
                  {p.holds.length > 0 && (
                    <span className="block">
                      {p.holds.join(' · ')} · {reviewerName(desk, s)}
                    </span>
                  )}
                  {s.invoice && (
                    <span className="block">
                      #{s.invoice.number} · {money(amounts?.checked?.total ?? s.invoice.totalCents)}
                      {amounts?.checked ? ' last verified' : ' at creation'}
                      {amounts?.zeroTax && (
                        <strong className="block text-destructive">Check tax · $0.00 on taxable lines</strong>
                      )}
                      {amounts?.changed && <strong className="block">Amounts changed in QuickBooks</strong>}
                      {s.state === 'posted' && amounts?.pending && (
                        <span className="block font-medium">Pending QuickBooks verification</span>
                      )}
                      {!amounts?.checked && !amounts?.pending && (
                        <strong className="block">Check QuickBooks · Amounts unverified</strong>
                      )}
                    </span>
                  )}
                </span>
                <span className="min-w-0">
                  {!!s.moves?.length && (
                    <strong className="block">
                      {s.moves
                        .map((m) => {
                          const l = p.lines.find((l) => l.id === m.lineId);
                          return l && l.quantity + ' ' + l.unit;
                        })
                        .filter(Boolean)
                        .join(', ')}{' '}
                      recorded
                    </strong>
                  )}
                  {!s.invoice && p.disposition === 'invoice' && p.lines.length > 0 && (
                    <span className="block">
                      {summarize(p).missing
                        ? 'Missing prices'
                        : money(summarize(p).cents) + ' before tax · waiting'}
                    </span>
                  )}
                  {s.moves?.length || 0} stock {s.moves?.length === 1 ? 'movement' : 'movements'}
                  {!!s.corrections?.length && <span className="block">{s.corrections.length} corrections</span>}
                  <span className="block text-muted-foreground">
                    {s.invoice ? invoiceStatus(s.invoice) : 'No email sent'}
                    {s.invoice?.balanceCents != null && ' · Balance ' + money(s.invoice.balanceCents)}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      ) : (
        <div className="rounded-xl border border-dashed p-8 text-center">
          <ClipboardList className="mx-auto mb-3 size-7" />
          {desk.slips.length ? (
            <p>No papers match these filters.</p>
          ) : (
            <>
              <h2 className="font-semibold">Start with the first slip</h2>
              <p className="mb-4 mt-1 text-sm text-muted-foreground">
                Copy what you have. Missing numbers and unanswered questions can wait.
              </p>
              <Button onClick={() => open('new')}>
                <Plus />
                Enter finished paperwork
              </Button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

function Workspace({ org, user, solo }: { solo: boolean; org: string; user: string }) {
  const filters = useStackFilters();
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const [selected, setSelected] = useState<Slip>();
  const [setup, setSetup] = useState(false);
  const [queryKey] = useState(() => ['finished-paperwork', org, user] as const);
  const client = useQueryClient();
  const query = useQuery({
    queryKey,
    queryFn: () => getDesk(org),
    gcTime: 0,
    retry: false,
    // Read saved results only. Never trigger an export or poll while editing a draft.
    refetchInterval: ({ state: { data } }) => {
      if (setup || !data?.settings.enabled || !(data.admin || data.grant)) return false;
      const id = params.get('slip');
      // The last receipt can arrive before the shop-wide check closes. Poll
      // only the visible stack notice, even if this filter is already verified.
      if (!id && batchInProgress(data.sync)) return 15_000;
      const term = normalize(filters.search);
      const waiting = id
        ? data.slips.some((s) => s.id === id && awaitingVerification(s))
        : (filters.group === 'All' || filters.group === 'Finished') &&
          data.slips.some((s) => awaitingVerification(s) && matchesSearch(s, term));
      return waiting ? 60_000 : false;
    },
    refetchOnWindowFocus: false,
  });
  const { data: desk, refetch } = query;
  const onSaved = useCallback(
    (s: Slip) => {
      client.setQueryData<Desk>(
        queryKey,
        (d) => d && { ...d, slips: [s, ...d.slips.filter((i) => i.id !== s.id)] },
      );
    },
    [client, queryKey],
  );

  const refresh = useCallback(async () => {
    const result = await refetch({ throwOnError: true });
    if (!result.data) throw new Error('Stack unavailable. Check your connection.');
    return result.data;
  }, [refetch]);

  function open(to: Destination) {
    const next = to === 'new' ? newSlip() : to === 'stack' ? undefined : to;
    setSelected(next);
    // Preserve the stack for browser Back. Moving between slips replaces the editor entry.
    const fromStack = location.state?.paperworkStack === org;
    if (!next && fromStack) {
      navigate(-1);
    } else {
      setParams(next ? { slip: next.id } : {}, {
        replace: !next || params.has('slip'),
        state: next && (!params.has('slip') || fromStack) ? { paperworkStack: org } : null,
      });
    }
    setSetup(false);
  }

  if (!desk)
    return (
      <Page>
        <PageHeader title="Finished paperwork" />
        {query.isError ? (
          <div role="alert" className="mt-4 space-y-3">
            <p>{query.error.message}</p>
            <Button variant="outline" onClick={() => void refetch()}>
              Retry
            </Button>
          </div>
        ) : (
          <p role="status" className="mt-4">
            Loading your stack…
          </p>
        )}
      </Page>
    );
  const requested = params.get('slip');
  const current = desk.slips.find(s => s.id === requested) ??
    (selected && selected.id === requested && selected.revision === 0 ? selected : undefined);
  const enabled = desk.settings.enabled && (desk.admin || !!desk.grant);
  const edit = enabled && current && !setup;
  return (
    <Page className="min-w-0 space-y-5">
      <PageHeader
        title="Finished paperwork"
        description={
          edit
            ? 'Save as you go. Nothing posts until you confirm.'
            : 'Enter completed visits, check stock and create unsent invoices.'
        }
        actions={
          !edit && (
            <>
              {enabled && !setup && (
                <>
                  <Button
                    variant="outline"
                    size="icon"
                    title="Refresh stack"
                    aria-label="Refresh stack"
                    onClick={() => void refetch()}
                  >
                    <RefreshCw />
                  </Button>
                  <PaperImport org={org} desk={desk} onSaved={() => void refetch()} />
                  <Button onClick={() => open('new')}>
                    <Plus />
                    New slip
                  </Button>
                </>
              )}
              {desk.admin && desk.settings.enabled && (
                <Button variant="outline" onClick={() => { if (!setup || confirmSettingsNavigation()) setSetup(!setup); }}>
                  <Settings2 />
                  {setup ? 'Back to stack' : 'Shop setup'}
                </Button>
              )}
            </>
          )
        }
      />
      {enabled && !setup && requested && !current && (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-md border p-3 text-sm">
          This slip is unavailable in the current shop.
          <Button variant="outline" onClick={() => open('stack')}>Back to stack</Button>
        </div>
      )}
      {query.isRefetchError && (
        <p role="alert" className="text-sm">
          Couldn’t refresh the stack. Showing the last saved results. Check your connection before continuing.
        </p>
      )}
      <div data-clarity-mask="true" className="min-w-0">
        {desk.admin && (setup || !enabled) ? (
          <Setup
            solo={solo}
            user={user}
            org={org}
            desk={desk}
            onSaved={() => {
              setSetup(false);
              void refetch();
            }}
          />
        ) : !enabled ? (
          <p>Finished paperwork is unavailable for this account. Your shop owner can enable access.</p>
        ) : current ? (
          <Editor key={current.id} initial={current} {...{ org, desk, onSaved, refresh }} navigate={open} />
        ) : (
          <Stack
            org={org}
            desk={desk}
            open={open}
            filters={filters}
            update={(d) => client.setQueryData(queryKey, d)}
            refresh={refresh}
          />
        )}
      </div>
    </Page>
  );
}

export default function FinishedPaperwork() {
  const { currentOrganization } = useOrganization();
  const { currentUser } = useUser();
  const access = usePaperworkAccess(currentOrganization?.id, currentUser?.id);
  if (access.data === false || (access.isError && access.data === undefined)) {
    return (
      <Page>
        <PageHeader title="Finished paperwork" />
        {access.data === false ? (
          <p className="mt-4">Ask your shop owner to give you access to finished paperwork.</p>
        ) : (
          <div role="alert" className="mt-4 space-y-3">
            <p>Could not check your paperwork access.</p>
            <Button variant="outline" onClick={() => void access.refetch()}>
              Retry
            </Button>
          </div>
        )}
      </Page>
    );
  }
  return currentOrganization && currentUser && access.data ? (
    <Workspace solo={isSingleUserShop(currentOrganization)} key={currentOrganization.id + currentUser.id} org={currentOrganization.id} user={currentUser.id} />
  ) : (
    <Page>
      <p role="status">Loading your account…</p>
    </Page>
  );
}
