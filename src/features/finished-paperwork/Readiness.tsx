import { formatDateTime } from '@/utils/dateFormatter';
import { defaultUserSettings } from '@/types/settings';
import { useId, useState } from 'react';
import { CircleAlert, CircleCheck, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { Desk, Settings } from './contract';
import { inspectTeam, sandboxStep, type SetupTarget, type SetupReview, type Readiness } from './accountingSetup';

const selectStyle = 'block mt-1 w-full rounded-md border bg-background p-2 text-sm';
const empty = { line1: '', city: '', state: '', postalCode: '' };
function SandboxRecords({ org, report, refresh }: { org: string; report: Readiness; refresh: () => void }) {
  const formId = useId();
  const [kind, setKind] = useState('customer');
  const [tax, setTax] = useState('');
  const [name, setName] = useState('');
  const [address, setAddress] = useState(empty);
  const [preview, setPreview] = useState<SetupReview>();
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<SetupReview>();
  const item = report.items.find((i) => i.kind === kind && !i.ready);
  const target: SetupTarget | undefined = item
    ? { type: 'item', kind: item.kind, taxable: tax === 'yes' }
    : kind === 'customer'
      ? { type: 'customer', name: 'QA - ' + name.trim(), taxable: tax === 'yes', address }
      : undefined;
  const incomplete =
    !target ||
    !tax ||
    (target.type === 'customer' &&
      (!name.trim() ||
        !target.address.line1.trim() ||
        !target.address.city.trim() ||
        !/^[A-Z]{2}$/.test(address.state) ||
        !/^\d{5}$/.test(address.postalCode)));
  if (report.environment !== 'sandbox' || !report.company || !report.realmId) return null;
  async function apply() {
    if (!target || incomplete || working) return;
    setError('');
    setWorking(true);
    setResult(undefined);
    try {
      const data = await sandboxStep(org, report, target, preview);
      if (!preview) setPreview(data);
      else {
        setResult(data);
        setPreview(undefined);
        setName('');
        setTax('');
        if (data.type === 'item') refresh();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Check the sandbox before continuing.');
      setPreview(undefined);
    } finally {
      setWorking(false);
    }
  }
  return (
    <details className="rounded-md border bg-background p-3">
      <summary className="cursor-pointer font-medium">Set up a sandbox record</summary>
      <p className="mt-2 text-muted-foreground">
        For training only. Review one new record at a time. Existing records stay unchanged.
      </p>
      {result && (
        <p role="status" className="my-2 font-medium">
          {result.name} created · ID {result.id}.{' '}
          {result.type === 'customer'
            ? 'Link the team to this customer before processing paperwork.'
            : 'Check the item list again.'}
        </p>
      )}
      <fieldset className="my-3 grid min-w-0 gap-3 sm:grid-cols-2" disabled={working || !!preview}>
        <label>
          Record to create
          <select
            className={selectStyle}
            value={kind}
            onChange={(e) => {
              setKind(e.target.value);
              setTax('');
              setResult(undefined);
              setError('');
            }}
          >
            <option value="customer">Training customer</option>
            {report.items
              .filter((i) => !i.ready)
              .map((i) => (
                <option key={i.kind} value={i.kind}>
                  {i.name} · Service
                </option>
              ))}
          </select>
        </label>
        <label>
          Tax setting
          <select className={selectStyle} value={tax} onChange={(e) => setTax(e.target.value)}>
            <option value="">Choose a setting</option>
            <option value="yes">Taxable</option>
            <option value="no">{kind === 'customer' ? 'Exempt' : 'Non-taxable'}</option>
          </select>
        </label>
        {kind === 'customer' && (
          <>
            <label className="sm:col-span-2" htmlFor={formId}>
              Customer name after “QA - ”
              <Input id={formId} value={name} maxLength={70} onChange={(e) => setName(e.target.value)} />
            </label>
            {(['line1', 'city', 'state', 'postalCode'] as const).map((key, i) => (
              <label key={key} htmlFor={formId + key}>
                {['Billing street', 'City', 'State code', 'ZIP code'][i]}
                <Input
                  id={formId + key}
                  value={address[key]}
                  maxLength={[90, 35, 2, 5][i]}
                  onChange={(e) =>
                    setAddress({
                      ...address,
                      [key]: key === 'state' ? e.target.value.toUpperCase() : e.target.value,
                    })
                  }
                />
              </label>
            ))}
          </>
        )}
      </fieldset>
      {preview && (
        <div className="mb-3 rounded border p-3">
          <p className="font-semibold">
            Create {preview.name} · {preview.taxable ? 'Taxable' : 'Non-taxable'}
          </p>
          <p>
            {preview.company} · Sandbox {preview.realmId}
          </p>
          {preview.address ? (
            <p>
              {[
                preview.address.line1,
                preview.address.city,
                preview.address.state,
                preview.address.postalCode,
              ].join(', ')}
            </p>
          ) : (
            <p>
              Service · {preview.incomeName} · Account {preview.incomeId}
            </p>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="my-2 text-destructive">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" disabled={working || incomplete} onClick={() => void apply()}>
          {working ? 'Checking…' : preview ? 'Create in sandbox' : 'Review sandbox record'}
        </Button>
        {preview && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={working}
            onClick={() => setPreview(undefined)}
          >
            Edit details
          </Button>
        )}
      </div>
    </details>
  );
}
function TeamReport({ org, id }: { org: string; id: string }) {
  const [report, setReport] = useState<Readiness>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function check() {
    setError('');
    setBusy(true);
    try {
      setReport(await inspectTeam(org, id));
    } catch (e) {
      setReport(undefined);
      setError(e instanceof Error ? e.message : 'Could not check QuickBooks.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <Button size="sm" type="button" onClick={() => void check()} disabled={busy || !id}>
          {busy && <Loader2 className="animate-spin" aria-hidden />}Check QuickBooks
        </Button>
        {id && (
          <a
            className="underline underline-offset-4"
            href={'/dashboard/teams/' + encodeURIComponent(id)}
            target="_blank"
            rel="noopener noreferrer"
          >
            Manage team payer ↗
          </a>
        )}
        <a
          className="underline underline-offset-4"
          href="/dashboard/organization/integrations"
          target="_blank"
          rel="noopener noreferrer"
        >
          Connections ↗
        </a>
      </div>
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      {report && !busy && (
        <>
          <div role="status" className="space-y-1">
            <h4 className="font-semibold">
              {report.ready && !report.taxIssue
                ? 'Payer and six sales items verified'
                : 'QuickBooks needs attention'}
            </h4>
            <p>
              {report.company || 'Company unverified'} · {report.environment} {report.realmId}
            </p>
            {report.payer && (
              <p>
                {report.payer} · ID {report.customerId} · {report.taxStatus}
              </p>
            )}
            {report.salesTax && <p className="break-words font-medium">Sales tax · {report.salesTax}</p>}
            {report.issues
              .filter((issue) => issue !== report.taxIssue)
              .map((issue) => (
                <p key={issue}>{issue}</p>
              ))}
          </div>
          {report.taxIssue && (
            <div role="alert" className="space-y-1 rounded-md border border-warning bg-warning/10 p-3">
              <h4 className="font-semibold">Check sales tax for {report.payer || 'this team'}</h4>
              <p>{report.taxIssue}</p>
              <p>After correcting the customer in QuickBooks, choose Check QuickBooks again before billing.</p>
            </div>
          )}
          <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {report.items.map((x) => (
              <li key={x.kind} className="flex gap-2 rounded border bg-background p-2">
                {x.ready ? (
                  <CircleCheck className="size-4 shrink-0 text-emerald-600" aria-hidden />
                ) : (
                  <CircleAlert className="size-4 shrink-0 text-amber-600" aria-hidden />
                )}
                <div>
                  {x.name}
                  <div className="text-xs text-muted-foreground">
                    {x.ready
                      ? x.taxable
                        ? 'Ready · Taxable'
                        : 'Ready · Non-taxable'
                      : x.issue || 'Verify active item, type and tax setting.'}
                  </div>
                </div>
              </li>
            ))}
          </ul>
          <SandboxRecords org={org} report={report} refresh={() => void check()} />
        </>
      )}
    </div>
  );
}
export function ShopReadiness({ desk, draft, org, solo }: { solo?: boolean; desk: Desk; draft: Settings; org: string }) {
  const [selectedTeamId, setSelectedTeamId] = useState(desk.teams[0]?.id || '');
  const team = desk.teams.find((t) => t.id === selectedTeamId && /^[a-zA-Z0-9_-]+$/.test(t.id))?.id ?? '';
  if (!desk.admin) return null;
  const unlinked = desk.teams.filter(
    (t) => !t.payer && draft.grants.some((g) => g.invoice && g.teamIds.includes(t.id)),
  );
  const noRates = ['Labor', 'Travel', 'Mileage'].filter(
    (_, i) => ![draft.laborCents, draft.travelCents, draft.mileageCents][i],
  );
  const firstCheck = !desk.sync?.lastCheck && !desk.sync?.lastAttempt
    && (!desk.sync?.issue || desk.sync.issue === 'No invoice check has run for this shop yet.');
  const expired = desk.sync?.lastCheck && Date.now() - Date.parse(desk.sync.lastCheck) > 2 * 60 * 60 * 1000;
  const issues = [
    ...unlinked.map((t) => 'Link a payer for ' + t.name + '.'),
    ...(noRates.length ? ['Set rates before billing ' + noRates.join(', ') + '.'] : []),
    ...(!draft.units.length ? ['Add stock units, sources and prices.'] : []),
    ...(!solo && !draft.grants.some((g) => g.invoice && g.issueStock && g.teamIds.length)
      ? ['No employee has both stock and invoice access.']
      : []),
  ];
  const checks = (
    <section className="space-y-3 rounded-lg border bg-muted/40 p-4 text-sm">
      {issues.length ? (
        <ul className="ml-4 list-disc">
          {issues.map((issue) => (
            <li key={issue}>{issue}</li>
          ))}
        </ul>
      ) : (
        <p>{solo ? 'Review pricing and unit conversions below.' : 'Assigned teams have payers. Review employee access and unit conversions below.'}</p>
      )}
      <div className="rounded border bg-background px-3 py-2">
        <p className="font-medium">Invoice status checks</p>
        <p>
          {desk.sync?.lastCheck
            ? 'Last successful check · ' + formatDateTime(desk.sync.lastCheck, defaultUserSettings)
            : firstCheck ? 'No invoice check has run yet.' : 'No successful check recorded yet.'}
        </p>
        {desk.sync?.lastAttempt && (
          <p>Last attempt · {formatDateTime(desk.sync.lastAttempt, defaultUserSettings)}</p>
        )}
        {!firstCheck && (desk.sync?.issue || expired) && (
          <p className="font-medium text-destructive">
            {desk.sync?.issue || 'The last check was more than two hours ago. Check the sync schedule.'}
          </p>
        )}
      </div>
      <label className="block">
        Team to verify
        <select value={team} onChange={(e) => setSelectedTeamId(e.target.value)} className={selectStyle}>
          {!team && <option value="">Choose a team</option>}
          {desk.teams.map((t) => (
            <option value={t.id} key={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      </label>
      {team && <p className="text-sm text-muted-foreground wrap-anywhere">
        {desk.teams.find((t) => t.id === team)?.payer || 'No payer linked'}
      </p>}
      <TeamReport key={org + team} id={team} org={org} />
    </section>
  );
  return (
    <details open={!solo || (!!desk.sync?.issue && !firstCheck) || !!expired}>
      <summary className="cursor-pointer font-semibold">
        {solo ? 'QuickBooks and stock setup' : 'Before handing over the stack'}
      </summary>
      {checks}
    </details>
  );
}
