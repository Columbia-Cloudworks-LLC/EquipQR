import { isSingleUserShop } from '@/utils/singleUserShop';
import type { Intake, SavedSheet } from './useManifestSync';
import { refreshPartViews } from '../utils/refreshPartViews';
import { ReceiptGuide, sources } from './ReceiptGuide';
import { BulkReview } from './BulkReview';
import { useCallback, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useOrganization } from '@/contexts/OrganizationContext';
import { useAuth } from '@/hooks/useAuth';
import { useFormatTimestamp } from '@/hooks/useFormatTimestamp';
import { Button } from '@/components/ui/button';
import Page from '@/components/layout/Page';
import { useBrowserOnline } from '@/components/bulk-edit/bulkEditPageImports';
import { useOrganizationMembers } from '@/features/organization/hooks/useOrganizationMembers';
import { inventory as inventoryKeys } from '@/lib/queryKeys';
import { useInventoryItems } from '../hooks/useInventory';
import { command, getJob } from './client';
import { Field, grid, input, panel, row } from './Controls';
import { includesLot, type Fields, type Payload, type Snapshot, type Work } from './model';
import { Count } from './Count';
import { Manifest } from './Manifest';
import { Labels } from './Labels';
import { Review } from './Review';
import { Report } from './Report';
import { conflictingLot } from './claims';

export default function Receiving() {
  const { currentOrganization } = useOrganization();
  const { user } = useAuth();
  if (!user || !currentOrganization) return <Page>Select an organization to receive parts.</Page>;
  return <Workspace solo={isSingleUserShop(currentOrganization)} key={user.id + currentOrganization.id} user={user.id} org={currentOrganization.id} />;
}

function Workspace({ user, org, solo }: { solo: boolean; user: string; org: string }) {
  const [params, setParams] = useSearchParams();
  const jobId = params.get('job') || '';
  const current = params.get('lot');
  const [intake, setIntake] = useState<Intake>();
  const active = intake?.job === jobId ? intake : undefined;
  const [busy, setBusy] = useState(false);
  const { formatTime } = useFormatTimestamp();
  const [lastSave, setLastSave] = useState<{ job: string; time: Date }>();
  const [failure, setFailure] = useState('');
  const [creating, setCreating] = useState(params.get('new') === '1');
  const [title, setTitle] = useState(params.get('sku') ? 'New delivery · ' + params.get('sku') + ' · ' : '');
  const [sources, setSources] = useState('C1, C2');
  const online = useBrowserOnline();
  const cache = useQueryClient();
  const key = ['receipt', org, user, jobId];
  const query = useQuery({
    queryKey: key,
    queryFn: () => getJob(user, org, jobId),
    networkMode: 'always',
    refetchOnWindowFocus: true,
    retry: false,
  });
  const onSaved = useCallback(
    (sheet: SavedSheet) => {
      cache.setQueryData<Snapshot>(['receipt', org, user, jobId], (old) =>
        old ? { ...old, ...sheet } : old
      );
    },
    [cache, org, user, jobId]
  );
  const data = query.data;
  const { data: catalog = [], isSuccess: catalogReady } = useInventoryItems(data?.manager ? org : undefined);
  const job = data?.jobs.find((j) => j.id === jobId);
  const lot = data?.lots.find((l) => l.id === current);
  const goto = (section: string, lotId?: string, id = jobId) =>
    setParams({ job: id, view: section, ...(lotId ? { lot: lotId } : {}) });
  const refresh = useCallback(async () => {
    refreshPartViews(cache, org, 'inventory');
    void cache.invalidateQueries({ queryKey: ['receipt-matches', org] });
    await cache.invalidateQueries({ queryKey: ['receipt', org, user] });
    await Promise.all([
      cache.invalidateQueries({ queryKey: inventoryKeys.listPrefix(org) }),
      cache.invalidateQueries({ queryKey: inventoryKeys.metadata(org) }),
      cache.invalidateQueries({ queryKey: ['inventory-item', org] }),
      cache.invalidateQueries({ queryKey: ['inventory-transactions', org] }),
    ]);
  }, [cache, org, user]);

  const run = async (fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setFailure('');
    setLastSave(undefined);
    try {
      await fn();
    } catch (e) {
      setFailure(
        e instanceof Error ? e.message : 'Could not complete that action. Check connectivity and retry.'
      );
    } finally {
      setBusy(false);
    }
  };
  const send = async (action: string, payload: Payload) => {
    await run(async () => {
      if (!online) throw Error('Reconnect to save this change.');
      await command(org, jobId, action, payload);
      await refresh();
      if (action === 'handoff') goto('Manifest');
      setLastSave({ job: jobId, time: new Date() });
    });
  };
  const sections = data?.manager
    ? ['Setup', 'Count', 'Manifest', 'Lots', 'Decisions', 'Labels', 'Report']
    : ['Count', 'Lots', 'Labels'];
  const section = sections.find((s) => s === params.get('view')) ?? 'Count';
  const work: Work | undefined =
    data && job
      ? {
          job,
          data,
          org,
          user,
          catalog,
          send,
          online,
          busy,
          refresh,
          run,
          manifestPending: (active?.pending ?? data.remaining ?? 0) + (data.otherPending ?? 0),
          manifestSaving: active?.saving,
        }
      : undefined;
  return (
    <Page maxWidth="full" padding="responsive">
      <div className="mx-auto max-w-6xl space-y-5">
        <div className={row + ' justify-between'}>
          <div>
            <Link className="text-sm text-muted-foreground underline" to={data?.manager ? '/dashboard/inventory' : '/dashboard'}>
              {data?.manager ? 'Inventory' : 'Home'}
            </Link>
            <h1 className="text-2xl font-bold">Receiving</h1>
          </div>
          <div className={row}>
            {!online && <b className="text-amber-700">Offline · drafts only</b>}
            <Button variant="outline" disabled={busy || !online} onClick={() => void query.refetch()}>
              Refresh
            </Button>
            {data?.manager && (
              <Button variant={creating ? 'outline' : 'default'} onClick={() => setCreating(!creating)}>{creating ? 'Cancel' : 'New receipt'}</Button>
            )}
          </div>
        </div>
        {active?.message && <p role="alert">{active.message}</p>}
        {query.isPending && <p role="status">Loading receipts…</p>}
        {query.isError && (
          <p role="alert" className="rounded-lg border p-4 text-sm">
            {online
              ? 'Could not load receipts. Select Refresh to try again. If this continues, contact support.'
              : 'Reconnect and open this receipt online before counting offline.'}
          </p>
        )}
        {failure && (
          <div role="alert" className="rounded-lg border border-destructive p-3 text-sm">
            {failure}
          </div>
        )}
        {data?.manager && (creating || !data.jobs.length) && (
          <section className={panel}>
            <h2 className="font-semibold">Start a shipment</h2>
            <p className="text-sm text-muted-foreground">
              Create one receipt for the job. Give each container a short code so you can reconcile it
              separately.
            </p>
            <div className={grid}>
              <Field
                label="Receipt name"
                value={title}
                onChange={setTitle}
                placeholder="Winter parts shipment"
                maxLength={140}
              />
              <Field label="Container codes, comma separated" value={sources} onChange={setSources} />
              <Button
                className="self-end"
                disabled={!title.trim() || !sources.trim() || busy || !online}
                onClick={() =>
                  void run(async () => {
                    const id = crypto.randomUUID();
                    await command(org, id, 'create', { title, containers: sources.split(',') });
                    setTitle('');
                    setCreating(false);
                    goto('Setup', undefined, id);
                  })
                }
              >
                Create receipt
              </Button>
            </div>
          </section>
        )}
        {data && !data.manager && !data.jobs.length && (
          <p>No counts assigned. Ask a parts manager to add you under Receiving → Setup.</p>
        )}
        {!!data?.jobs.length && (
          <div className={row}>
            <select
              className={input + ' sm:max-w-sm'}
              aria-label="Receipt"
              value={jobId}
              onChange={(e) => goto('Count', undefined, e.target.value)}
            >
              <option value="">Choose a receipt…</option>
              {data.jobs.map((j) => (
                <option key={j.id} value={j.id}>
                  {j.title} · {j.closed.length}/{j.containers.length} closed
                </option>
              ))}
            </select>
            {job && (
              <p className="text-sm text-muted-foreground">
                {data.lots.length} {data.lots.length === 1 ? 'lot' : 'lots'} ·{' '}
                {data.lots.filter((l) => l.label === 'verified').length} verified · {data.devices.length}{' '}
                active {data.devices.length === 1 ? 'device' : 'devices'}
                <span role="status">
                  {lastSave?.job === jobId ? ` · Saved at ${formatTime(lastSave.time)}` : ''}
                </span>
              </p>
            )}
          </div>
        )}
        {!job && data?.jobs.some((j) => j.closed.length < j.containers.length) && (
          <section className={panel}>
            <h2 className="font-semibold">Resume an open receipt</h2>
            <div className={row}>
              {data.jobs
                .filter((j) => j.closed.length < j.containers.length)
                .map((j) => (
                  <Button key={j.id} variant="outline" onClick={() => goto('Count', undefined, j.id)}>
                    {j.title} · {j.containers.length - j.closed.length} open
                  </Button>
                ))}
            </div>
          </section>
        )}
        {data && (work || data.manager) && <ReceiptGuide currentStep={section} w={work} manager={data.manager} goto={goto} />}
        {work && (
          <>
            <nav aria-label="Receiving steps" className="flex flex-wrap gap-1 border-b pb-2">
              {sections.map((s) => (
                <Button
                  key={s}
                  disabled={busy}
                  size="sm"
                  variant={section === s ? 'default' : 'ghost'}
                  aria-current={section === s ? 'page' : undefined}
                  onClick={() => goto(s)}
                >
                  {s}
                </Button>
              ))}
            </nav>
            <div key={jobId}>
              {section === 'Setup' && <Setup w={work} solo={solo} />}
              {section === 'Count' && (
                <Count key={current ?? 'new'} w={work} lot={lot} done={() => goto('Count')} />
              )}
              {['Manifest', 'Decisions'].includes(section) && !catalogReady && (
                <p role="status">
                  Waiting for the Parts catalog before matching or posting stock. Refresh if unavailable.
                </p>
              )}
              {work.data.manager && catalogReady && (
                <Manifest
                  key={work.data.handoff ?? 'original'}
                  w={work}
                  visible={section === 'Manifest'}
                  onSetup={() => goto('Setup')}
                  notify={setIntake}
                  onSaved={onSaved}
                />
              )}
              {section === 'Lots' && <Lots w={work} goto={goto} />}
              {section === 'Labels' && <Labels w={work} focus={lot} />}
              {section === 'Decisions' && catalogReady && !lot && (
                <BulkReview w={work} choose={(id) => goto('Decisions', id)} />
              )}
              {section === 'Decisions' && catalogReady && (
                <Review w={work} lot={lot} choose={(id) => goto('Decisions', id)} />
              )}
              {section === 'Report' && <Report w={work} choose={(id) => goto('Decisions', id)} />}
            </div>
          </>
        )}
      </div>
    </Page>
  );
}

function Setup({ w, solo }: { solo: boolean; w: Work }) {
  const { formatDateTime } = useFormatTimestamp();
  const [reasons, setReasons] = useState<Fields>({});
  const [bin, setBin] = useState('');
  const { data: members = [] } = useOrganizationMembers(w.org);
  const link = window.location.origin + '/dashboard/inventory/receiving?job=' + w.job.id;
  return (
    <div className="space-y-4">
      {w.data.sheets
        ?.filter((s) => s.remaining && s.actor !== w.user)
        .map((s) => (
          <section className={panel} key={s.revision}>
            <h2 className="font-semibold">Counter handoff · {s.name}</h2>
            <p>
              {sources(s.rows)} · {s.remaining} unposted · Last saved{' '}
              {s.saved ? formatDateTime(s.saved) : 'unknown'}
            </p>
            <p>
              Have the counter finish their sheet or confirm a handoff. Taking over moves their saved rows to
              your Manifest and records the change.
            </p>
            <Field
              label={'Handoff reason for ' + s.name}
              value={reasons[s.actor] ?? ''}
              onChange={(v) => setReasons({ ...reasons, [s.actor]: v })}
            />
            {!!w.data.remaining && <p>Finish your own rows first.</p>}
            <Button
              disabled={
                !w.online || w.busy || !!w.manifestSaving || !!w.data.remaining || !reasons[s.actor]?.trim()
              }
              onClick={() =>
                void w.send('handoff', {
                  from: s.actor,
                  revision: s.revision,
                  base: w.data.revision ?? null,
                  reason: reasons[s.actor],
                })
              }
            >
              Take over manifest
            </Button>
          </section>
        ))}
      <section className={panel}>
        <h2 className="font-semibold">Warehouse bins</h2>
        <p className="text-sm text-muted-foreground">
          Use a fixed warehouse, aisle, rack and shelf code. Print bin tags under Labels.
        </p>
        <div className={row}>
          <Field
            label="Bin code"
            value={bin}
            onChange={(v) => setBin(v.toUpperCase())}
            placeholder="WH1-A02-R03-S1"
          />
          <Button
            className="self-end"
            disabled={w.busy || !w.online || !/^[A-Z0-9][A-Z0-9._-]{0,47}$/.test(bin)}
            onClick={() => void w.send('bin', { bin })}
          >
            Register bin
          </Button>
        </div>
        <p className="text-sm">{w.data.bins.join(' · ') || 'Register a staging bin to start.'}</p>
      </section>
      {solo ? (
        <p className="text-sm">You can count, approve and sign off this receipt yourself. Finish each device before closing.</p>
      ) : (
        <section className={panel}>
          <h2 className="font-semibold">Counting crew</h2>
          <p className="text-sm text-muted-foreground">
            Assign this receipt without granting catalog, pricing or approval rights. Existing permissions still
            apply.
          </p>
          <Button
            variant="outline"
            onClick={() =>
              void w.run(async () => {
                await navigator.clipboard.writeText(link);
                toast.success('Receipt link copied');
              })
            }
          >
            Copy crew link
          </Button>
          {members
            .filter((m) => m.status === 'active' && m.role === 'member')
            .map((m) => (
              <div key={m.id} className={row + ' justify-between border-t pt-2'}>
                {m.name || m.email}
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!w.online || w.busy}
                  onClick={() => void w.send('assign', { counter: m.id })}
                >
                  {w.job.counters.includes(m.id) ? 'Remove counter' : 'Assign counter'}
                </Button>
              </div>
            ))}
        </section>
      )}
      <section className={panel}>
        <h2 className="font-semibold">Container sign-off</h2>
        <p className="text-sm">
          Each device must sync and finish counting. Check the manifest and verify labels before closing.
        </p>
        {w.job.containers.map((source) => {
          const closed = w.job.closed.includes(source);
          const lots = w.data.lots.filter((l) => l.container === source);
          return (
            <div key={source} className={row + ' justify-between'}>
              {source} · {lots.filter((l) => l.approved_at).length}/{lots.length} approved ·{' '}
              {lots.filter((l) => l.label !== 'verified').length} need labels
              <Button
                variant="outline"
                disabled={
                  w.busy ||
                  !w.online ||
                  (!closed &&
                    (!!w.manifestPending ||
                      !!w.manifestSaving ||
                      !!w.data.devices.length ||
                      !lots.length ||
                      lots.some((l) => !l.approved_at || l.label !== 'verified')))
                }
                onClick={() => void w.send(closed ? 'reopen' : 'close', { source })}
              >
                {closed ? 'Reopen' : 'Close'} {source}
              </Button>
            </div>
          );
        })}
      </section>
    </div>
  );
}

function Lots({ w, goto }: { w: Work; goto: (section: string, id: string) => void }) {
  const [params] = useSearchParams();
  const [query, setQuery] = useState(params.get('bin') || '');
  const [move, setMove] = useState<Fields>({});
  const lots = w.data.lots.filter((l) => includesLot(l, query));
  return (
    <div className="space-y-3">
      <Field label="Find a lot, marking, tote or bin" value={query} onChange={setQuery} />
      <p className="text-sm text-muted-foreground">
        {lots.length} {lots.length === 1 ? 'match' : 'matches'} · Counts are in stock units. Positions show
        released shop balances.
      </p>
      {lots.map((l) => (
        <article key={l.id} className={panel}>
          <div className={row + ' justify-between'}>
            <div>
              <strong>
                {l.tag} · {l.data.name || 'Unidentified'}
              </strong>
              <p className="text-sm">
                {l.container}{l.data.tote?.trim() && ` / ${l.data.tote.trim()}`} · Intake {l.bin} ·{' '}
                {l.qty ?? 'Uncounted'} {l.unit} ·{' '}
                {l.data.condition} · Label {l.label}
              </p>
              {w.data.manager && conflictingLot(w.data, l.data, l) && (
                <p className="text-sm font-semibold text-amber-800 dark:text-amber-300">Conflicting tag · Review delivery</p>
              )}
            </div>
            <div className={row}>
              {!l.approved_at && (
                <Button variant="outline" onClick={() => goto('Count', l.id)}>
                  Identify / recount
                </Button>
              )}
              <Button variant="outline" onClick={() => goto('Labels', l.id)}>
                Label
              </Button>
              {w.data.manager && (
                <Button aria-label={'Review ' + l.tag} onClick={() => goto('Decisions', l.id)}>Review</Button>
              )}
            </div>
          </div>
          {Object.entries(l.positions).map(([code, n]) => (
            <div className={row} key={code}>
              <b>
                {code} · {n} {l.unit}
              </b>
              {w.job.closed.includes(l.container) ? (
                <span>Reopen before moving</span>
              ) : move.id === l.id && move.source === code && move.version === String(l.version) ? (
                <>
                  <Field
                    label="Destination"
                    options={['', ...w.data.bins.filter((b) => b !== code)]}
                    value={move.bin}
                    onChange={(bin) => setMove({ ...move, bin })}
                  />
                  <Field
                    label="Quantity"
                    type="number"
                    min={1}
                    value={move.qty}
                    onChange={(qty) => setMove({ ...move, qty })}
                  />
                  <Button
                    disabled={w.busy || !w.online || !move.bin || !(+move.qty > 0 && +move.qty <= n)}
                    onClick={() => void w.send('transfer', { ...move, version: l.version })}
                  >
                    Confirm transfer
                  </Button>
                  <Button variant="ghost" onClick={() => setMove({})}>
                    Cancel
                  </Button>
                </>
              ) : (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    setMove({ source: code, id: l.id, qty: String(n), version: String(l.version) })
                  }
                >
                  Move
                </Button>
              )}
            </div>
          ))}
        </article>
      ))}
    </div>
  );
}
