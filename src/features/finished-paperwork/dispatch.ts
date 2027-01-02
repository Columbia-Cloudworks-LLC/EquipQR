import type { Desk, Paper } from './contract';
import { approvedTeams, machineConflicts, unitNumber } from './matching';
import { sourceFromNotes } from './importPaper';
import { normalize } from './model';

function confirmation(desk: Desk, paper: Paper) {
  const records =
    desk.settings.confirmations?.filter((c) => normalize(c.reference) === normalize(paper.reference)) ?? [];
  if (!paper.reference.trim() || records.length !== 1) return '';
  const note = records[0].note;
  const references = Array.from(note.matchAll(/\bdispatch\s+([A-Za-z0-9_/-]+)\s+confirms?\b/gi), (m) =>
    normalize(m[1]),
  );
  return references.some((reference) => reference !== normalize(paper.reference)) ? '' : note;
}
function unique(values: string[]) {
  const entries = [...new Set(values)];
  return entries.length === 1 ? entries[0] : undefined;
}

export function paymentTerms(desk: Desk, paper: Paper) {
  const note = confirmation(desk, paper);
  const billing = sourceFromNotes(paper).labor_and_billing_notes ?? '';
  const matches = (s: string) => Array.from(s.matchAll(/\bnet[\s-]*(\d{1,3})\b/gi), (m) => m[1]);
  const fromOwner = matches(note);
  const terms = unique([...fromOwner, ...matches(billing)]);
  const ambiguous = [note, billing].some((text) =>
    text
      .split(/[.;\n]/)
      .some(
        (clause) =>
          matches(clause).length &&
          /[?]|\bnet[\s-]*\d+\s*(?:\/|-|or\b|to\b)\s*\d+|\b(?:not|no|pending|disputed|proposed|instead|unclear|cancelled|unconfirmed)\b/i.test(
            clause,
          ),
      ),
  );
  if (!terms || ambiguous) return {};
  return { terms, ownerTerms: fromOwner.length > 0 };
}

export function billingDates(invoiceDate: string, days: number) {
  const date = new Date(invoiceDate + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() + days);
  return { invoiceDate, dueDate: date.toISOString().slice(0, 10) };
}

function agreesWithDate(raw: string, date: string) {
  if (!raw.trim()) return true;
  const month = Number(date.slice(5, 7)),
    day = Number(date.slice(8, 10));
  const numeric = /^\s*(\d{1,2})[/-](\d{1,2})\s*$/.exec(raw);
  if (numeric) return +numeric[1] === month && +numeric[2] === day;
  const named = /^\s*([a-z]{3,9})\.?\s+(\d{1,2})\s*$/i.exec(raw);
  return (
    !!named &&
    +named[2] === day &&
    'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ')[month - 1] === named[1].slice(0, 3).toLowerCase()
  );
}

// Only a scoped owner confirmation is authoritative. Keep customer notes, other
// references, mixed dates and partial serial numbers out of the dispatch match.
export function dispatchProposal(desk: Desk, paper: Paper, today: string, frozen: boolean) {
  const note = confirmation(desk, paper);
  const fields: Partial<Paper> = {};
  const labels: string[] = [];
  if (!note) return { fields, labels };
  const source = sourceFromNotes(paper);
  const dispatch = Array.from(note.matchAll(/\bdispatch\s+([A-Za-z0-9_/-]+)\s+confirms?\s+([^.;\n]+)/gi));
  const clause =
    dispatch.length === 1 && normalize(dispatch[0][1]) === normalize(paper.reference) ? dispatch[0][2] : '';
  if (dispatch.length && !clause) return { fields, labels };
  const explicit =
    !frozen && /^(?:\d{4}-\d{2}-\d{2}(?:\s*,?\s+unit\s*#?\s*\d+)?|unit\s*#?\s*\d+)$/i.test(clause.trim());
  if (explicit) {
    const day = unique(Array.from(note.matchAll(/\b\d{4}-\d{2}-\d{2}\b/g), (m) => m[0]));
    const date = day && new Date(day + 'T00:00:00Z');
    const job = desk.jobs?.find((j) => j.id === paper.workOrderId);
    if (
      day &&
      clause.includes(day) &&
      date &&
      Number.isFinite(date.getTime()) &&
      date.toISOString().slice(0, 10) === day &&
      day <= today &&
      !paper.serviceDate &&
      agreesWithDate(source.service_date ?? '', day) &&
      (!job || job.serviceDate === day)
    ) {
      fields.serviceDate = day;
      labels.push('Service date · ' + day);
    }
    const unit = unique(Array.from(note.matchAll(/\bunit\s*#?\s*(\d+)\b/gi), (m) => unitNumber(m[1]) ?? ''));
    const teams = approvedTeams(desk.teams, paper.customer, desk.settings.aliases);
    const team = teams.length === 1 ? teams[0] : undefined;
    if (
      unit &&
      unitNumber(clause) === unit &&
      team &&
      (!paper.teamId || paper.teamId === team.id) &&
      !paper.equipmentId &&
      !paper.newEquipment &&
      !paper.workOrderId &&
      !paper.newVisitReason &&
      (!paper.serviceDate || !day || paper.serviceDate === day)
    ) {
      const machines = desk.equipment.filter((e) => e.teamId === team.id && unitNumber(e.name) === unit);
      const machine = machines.length === 1 ? machines[0] : undefined;
      const pin = /\b(?:PIN|SN|S\/N)\s*:\s*([^\s,;]+)/i.exec(source.serial_or_unit_id ?? '')?.[1];
      if (
        machine &&
        (!pin || normalize(pin) === normalize(machine.serial)) &&
        !machineConflicts(paper, machine) &&
        (!source.serial_or_unit_id ||
          unitNumber(source.serial_or_unit_id) === unit ||
          normalize(source.serial_or_unit_id) === normalize(machine.serial))
      ) {
        if (!paper.teamId) {
          fields.teamId = team.id;
          labels.push('Team · ' + team.name + (team.payer ? ' · Bill to ' + team.payer : ''));
        }
        fields.equipmentId = machine.id;
        if (!paper.matchEvidence?.trim()) fields.matchEvidence = dispatch[0][0];
        labels.push('Machine · ' + machine.name + ' · ' + machine.serial);
      }
    }
  }
  const { terms, ownerTerms } = paymentTerms(desk, paper);
  if (ownerTerms && terms === '30' && !paper.dueDate && paper.disposition === 'invoice') {
    const invoice = paper.invoiceDate || today;
    const dates = billingDates(invoice, 30);
    if (!paper.invoiceDate) fields.invoiceDate = dates.invoiceDate;
    fields.dueDate = dates.dueDate;
    labels.push('Net 30 · Invoice ' + invoice + ' · Due ' + dates.dueDate);
  }
  return { fields, labels };
}
