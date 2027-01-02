import { useState } from 'react';
import { Check, Plus, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import type { Desk, Paper, Slip } from './contract';
import { Choice, Field, Heading } from './Fields';
import { findMatches } from './model';
import { approvedTeams, machineConflicts, machineEvidence, verifiedPayer } from './matching';
import { Visits } from './Visits';
import { sourceFromNotes } from './importPaper';

type IntakeProps = { desk: Desk; paper: Paper; patch: (fields: Partial<Paper>) => void; frozen: boolean };

export function Source({ desk, paper, patch, frozen, duplicate }: IntakeProps & { duplicate?: Slip }) {
  const source = sourceFromNotes(paper);
  const estimate = /(?:~|approx(?:imately)?\.?|about)\s*(\d+(?:\.\d+)?)/i.exec(source.hour_meter ?? '')?.[1];
  return (
    <section className="space-y-4 rounded-xl border bg-card p-4 sm:p-5">
      <Heading step="1">Copy the paper</Heading>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field
          title="Paper number"
          maxLength={160}
          value={paper.reference}
          disabled={frozen}
          placeholder="Work order or ticket number"
          onChange={(e) => patch({ reference: e.target.value })}
        />
        <Field
          title="Service date"
          hint={
            source.service_date
              ? 'On paper · ' +
                source.service_date +
                (paper.serviceDate ? '' : ' · Confirm the year from dispatch.')
              : undefined
          }
          type="date"
          max={new Date().toISOString().slice(0, 10)}
          value={paper.serviceDate}
          disabled={frozen}
          onChange={(e) =>
            patch({ serviceDate: e.target.value, workOrderId: undefined, newVisitReason: undefined })
          }
        />
        {duplicate && (
          <p className="text-sm text-destructive sm:col-span-2" role="alert">
            This paper number or completed visit is already in the stack. Check the match or open the original.
          </p>
        )}
        <Field
          title="Customer as written"
          value={paper.customer}
          onChange={(e) =>
            patch({
              customer: e.target.value,
              ...(!frozen && paper.teamId
                ? {
                    teamId: undefined,
                    workOrderId: undefined,
                    equipmentId: undefined,
                    matchEvidence: undefined,
                    newVisitReason: undefined,
                  }
                : {}),
            })
          }
        />
        <Field title="Written by" value={paper.author} onChange={(e) => patch({ author: e.target.value })} />
        <Field
          title="Machine as written"
          value={paper.equipment}
          disabled={frozen}
          onChange={(e) => patch({ equipment: e.target.value, matchEvidence: undefined })}
        />
        <Field
          title="Serial, PIN or unit as written"
          value={paper.serial}
          disabled={frozen}
          onChange={(e) =>
            patch({
              serial: e.target.value,
              matchEvidence: undefined,
              newVisitReason: undefined,
              equipmentId: undefined,
              workOrderId: undefined,
              newEquipment: undefined,
            })
          }
        />
      </div>
      <div>
        <label htmlFor="paper-notes" className="text-sm font-medium">
          Service and parts notes
        </label>
        <Textarea
          className="mt-1.5 max-h-96"
          rows={Math.min(14, Math.max(3, paper.notes.split('\n').length))}
          id="paper-notes"
          value={paper.notes}
          placeholder="Keep the original wording, including unclear numbers and instructions."
          onChange={(e) => patch({ notes: e.target.value })}
        />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Choice
          title="Performed by"
          value={paper.performerName !== undefined ? 'written' : paper.performerId ?? ''}
          disabled={frozen}
          onChange={(e) => patch(e.target.value === 'written'
            ? { performerId: undefined, performerName: '' }
            : { performerId: e.target.value || undefined, performerName: undefined })}
          hint="Leave unknown if the paper doesn’t say. No inspection results are assumed."
        >
          <option value="">Unknown</option>
          <option value="written">Enter a name from the paper</option>
          {desk.members.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </Choice>
        {paper.performerName !== undefined && (
          <Field title="Name on the service record" value={paper.performerName} disabled={frozen}
            maxLength={100} onChange={e => patch({ performerName: e.target.value })} />
        )}
        <Field
          title="Meter at service"
          hint={source.hour_meter && 'On paper · ' + source.hour_meter}
          type="number"
          min={0}
          step="any"
          inputMode="decimal"
          disabled={frozen}
          placeholder="Unknown"
          value={paper.meter ?? ''}
          onChange={(e) => patch({ meter: e.target.value ? Number(e.target.value) : undefined })}
        >
          {!frozen && estimate && paper.meter == null && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => patch({ meter: Number(estimate), approximate: true })}
            >
              Use about {estimate}
            </Button>
          )}
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="size-4"
              checked={!!paper.approximate}
              disabled={frozen}
              onChange={(e) => patch({ approximate: e.target.checked })}
            />
            Approximate reading
          </label>
        </Field>
        {paper.disposition === 'invoice' && (
          <Field
            className="sm:col-span-2"
            title="Service summary for the customer"
            placeholder="For example, replaced windshield and wiper blade"
            maxLength={100}
            value={paper.customerSummary ?? ''}
            disabled={frozen}
            onChange={(e) => patch({ customerSummary: e.target.value || undefined })}
            hint="Use the paper to describe the work in one sentence. The invoice also shows the machine and ID as written, service date and meter. Keep private notes and costs out."
          />
        )}
      </div>
    </section>
  );
}

function NewMachine({ paper, patch }: IntakeProps) {
  const details = paper.newEquipment;
  if (!details) return null;
  const fields = [
    ['name', 'Machine name'],
    ['serial', 'Verified serial or PIN'],
    ['manufacturer', 'Manufacturer'],
    ['model', 'Model'],
    ['location', 'Location'],
  ] as const;
  return (
    <div className="grid gap-3 rounded-lg border bg-muted/30 p-3 sm:grid-cols-2">
      <p className="text-sm sm:col-span-2">
        The machine will be added when you confirm the work. Tracking starts on the day you enter it. Keep unit
        numbers separate from serials.
      </p>
      {fields.map(([name, title]) => (
        <Field
          key={name}
          title={title}
          value={details[name]}
          onChange={(e) => patch({ newEquipment: { ...details, [name]: e.target.value } })}
        />
      ))}
      <Button variant="outline" className="self-end" onClick={() => patch({ newEquipment: undefined })}>
        Cancel new machine
      </Button>
    </div>
  );
}

export function Match(props: IntakeProps & { reconfirm?: () => void; payerConfirmed?: boolean }) {
  const { desk, paper, patch, frozen } = props;
  const [query, setQuery] = useState<string>();
  const selected = desk.equipment.find((e) => e.id === paper.equipmentId && e.teamId === paper.teamId);
  const team = desk.teams.find((t) => t.id === paper.teamId);
  const term = query ?? paper.serial;
  const matches = findMatches(desk, paper, term);
  const serialMismatch =
    selected && paper.serial && selected.serial?.trim().toLowerCase() !== paper.serial.trim().toLowerCase();
  const approved = approvedTeams(desk.teams, paper.customer, desk.settings.aliases);
  const customers = new Set(approved.map((t) => t.id));
  const evidenceRequired = selected && machineConflicts(paper, selected);
  const clear = {
    equipmentId: undefined,
    workOrderId: undefined,
    newEquipment: undefined,
    matchEvidence: undefined,
    newVisitReason: undefined,
  };
  return (
    <section id="paperwork-match" className="scroll-mt-20 space-y-4 rounded-xl border bg-card p-4 sm:p-5">
      <Heading step="2">Match the customer and machine</Heading>
      <Choice
        title="Customer team"
        value={paper.teamId ?? ''}
        disabled={frozen}
        onChange={(e) => {
          setQuery(undefined);
          patch({ teamId: e.target.value || undefined, ...clear });
        }}
        hint={
          paper.disposition !== 'invoice'
            ? 'Choose the team that keeps the machine. You can record this visit without QuickBooks.'
            : team
              ? team.payer
                ? 'Bill to ' + team.payer
                : 'No QuickBooks payer linked. You can save and set aside.'
              : 'You can save unmatched paperwork.'
        }
      >
        <option value="">{paper.disposition === 'invoice' ? 'Choose a team and billing customer' : 'Choose a team'}</option>
        {desk.teams.map((t) => (
          <option
            key={t.id}
            value={t.id}
            disabled={
              paper.disposition === 'invoice' &&
              !!paper.customer.trim() &&
              !!t.payer &&
              !customers.has(t.id) &&
              !desk.settings.confirmations?.some((c) => c.reference === paper.reference)
            }
          >
            {t.name} · {t.payer ? 'Bill to ' + t.payer : 'No payer linked'}
          </option>
        ))}
      </Choice>
      {!frozen && !team && approved.length === 1 && (
        <Button
          variant="outline"
          size="sm"
          className="h-auto whitespace-normal"
          onClick={() => patch({ ...clear, teamId: approved[0].id })}
        >
          Use verified match · {approved[0].payer || approved[0].name}
        </Button>
      )}
      {props.reconfirm && team?.payer && verifiedPayer(desk, paper) && (
        <div className="space-y-2 rounded-lg border bg-muted/30 p-3 text-sm">
          <p className="break-words">
            Check that “{paper.customer}” should be billed to <strong>{team.payer}</strong> in QuickBooks.
            Reconfirming keeps this visit, machine, stock and any holds unchanged.
          </p>
          {props.payerConfirmed && (
            <p role="status">Payer saved. Review the invoice to check the company and total.</p>
          )}
          <Button variant="outline" size="sm" onClick={props.reconfirm}>
            Reconfirm payer
          </Button>
        </div>
      )}
      {!!paper.customer.trim() &&
        paper.disposition === 'invoice' &&
        approved.length !== 1 &&
        !verifiedPayer(desk, paper) && (
          <p className="text-sm">
            No unique approved name for “{paper.customer}”. Keep the original name and {desk.admin
              ? 'verify the payer in Shop setup.' : 'set aside for the shop owner to verify the payer.'}
          </p>
        )}
      {team && selected && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-success/40 bg-success/5 p-3 text-sm">
            <div className="min-w-0 break-words">
              <p className="font-semibold">{selected.name}</p>
              <p>
                {selected.manufacturer} {selected.model} · {selected.serial || 'No serial'}
              </p>
              {serialMismatch && (
                <p className="font-medium">
                  The identifier on paper differs. Verify the serial before continuing.
                </p>
              )}
              <p className="text-muted-foreground">
                {selected.meter == null ? 'No current reading' : 'Current meter ' + selected.meter}
              </p>
              {paper.meter != null && selected.meter != null && paper.meter < selected.meter && (
                <p>This reading is lower. Verify the date and unit. The current meter will stay unchanged.</p>
              )}
            </div>
            {!frozen && (
              <Button variant="outline" size="sm" onClick={() => patch(clear)}>
                Change machine
              </Button>
            )}
          </div>
          {!frozen && evidenceRequired && (
            <Field
              title="Machine match evidence"
              value={machineEvidence(paper) ?? ''}
              hint="The identifiers or model differ. Record the dispatch record or verified serial that confirms this machine."
              onChange={(e) => patch({ matchEvidence: e.target.value })}
            />
          )}
          {!frozen && <Visits key={selected.id + paper.serviceDate} desk={desk} paper={paper} patch={patch} />}
        </>
      )}
      {team &&
        !selected &&
        !frozen &&
        (paper.newEquipment ? (
          <NewMachine {...props} />
        ) : (
          <div className="space-y-2">
            <Field
              title="Find a machine on this team"
              value={term}
              type="search"
              placeholder="Search serial, name or model"
              onChange={(e) => setQuery(e.target.value)}
            />
            {term && (
              <Button size="sm" variant="link" onClick={() => setQuery('')}>
                Show all machines for this team
              </Button>
            )}
            <div className="max-h-64 overflow-y-auto rounded-lg border">
              {matches.length ? (
                matches.slice(0, 50).map(({ asset, exact, partial, unitMatch }) => (
                  <button
                    key={asset.id}
                    type="button"
                    className="flex w-full items-center justify-between gap-2 border-b p-3 text-left text-sm last:border-0 hover:bg-muted focus-visible:bg-muted"
                    onClick={() => patch({ ...clear, equipmentId: asset.id })}
                  >
                    <span className="min-w-0 break-words">
                      <strong className="block">{asset.name}</strong>
                      <span className="block">
                        {asset.manufacturer} {asset.model} · {asset.serial || 'No serial'}{' '}
                        {asset.meter != null && '· Meter ' + asset.meter}
                      </span>
                      <span className={exact ? 'font-medium' : 'text-muted-foreground'}>
                        {exact
                          ? 'Exact serial'
                          : unitMatch
                            ? 'Matching unit number. Check the model and serial.'
                            : partial
                              ? 'Serial contains this text. Verify the unit.'
                              : 'Check the machine and serial.'}
                      </span>
                    </span>
                    <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium">
                      <Check size={14} />
                      Select
                    </span>
                  </button>
                ))
              ) : (
                <p className="flex items-center gap-2 p-3 text-sm">
                  <Search size={16} />
                  No match. Try another spelling or set aside.
                </p>
              )}
            </div>
            {matches.length > 50 && (
              <p className="text-xs text-muted-foreground">Showing 50 of {matches.length}. Narrow your search.</p>
            )}
            {(desk.admin || desk.grant?.createEquipment) && (
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  patch({
                    ...clear,
                    newEquipment: {
                      name: paper.equipment,
                      manufacturer: '',
                      model: '',
                      serial: '',
                      location: '',
                    },
                  })
                }
              >
                <Plus />
                Add missing equipment
              </Button>
            )}
          </div>
        ))}
      {frozen && !selected && paper.newEquipment && (
        <p>
          {paper.newEquipment.name} · {paper.newEquipment.serial}
        </p>
      )}
    </section>
  );
}
