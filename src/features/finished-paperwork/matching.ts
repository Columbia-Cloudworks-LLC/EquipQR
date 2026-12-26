import type { Desk, Paper } from './contract';

const key = (value?: string) => value?.trim().toLowerCase() ?? '';
export function approvedTeams(teams: Desk['teams'], customer: string, aliases?: Desk['settings']['aliases']) {
  const written = key(customer);
  if (!written) return [];
  return teams.filter(
    (t) =>
      [t.name, t.customerName, t.payer].some((name) => key(name) === written) ||
      aliases?.some((alias) => alias.teamId === t.id && key(alias.name) === written && alias.evidence.trim()),
  );
}

export function unitNumber(s: string) {
  const label = /(?:\bunit[\s.#-]*|#\s*)(\d+)\b/i.exec(s)?.[1] ?? /^\s*(\d+)\s*$/.exec(s)?.[1];
  return label?.replace(/^0+(?=\d)/, '');
}

export function machineConflicts(p: Paper, machine: Desk['equipment'][number]) {
  const unit = unitNumber(p.serial);
  const unitMatched = unit && unit === unitNumber(machine.name);
  const exact = !!p.serial && key(machine.serial) === key(p.serial);
  const model = key(machine.model);
  const modelTokens = key(p.equipment).match(/\b[a-z0-9-]*\d[a-z0-9-]*\b/g) ?? [];
  const modelConflict =
    model && modelTokens.length && !modelTokens.some((t) => model.includes(t) || t.includes(model));
  return !!(modelConflict || (!exact && !unitMatched && p.serial.trim()));
}

export function sameVisits(desk: Desk, paper: Paper) {
  return (desk.jobs ?? []).filter(
    (j) =>
      j.equipmentId === paper.equipmentId &&
      (j.serviceDate === paper.serviceDate || (!!paper.reference && key(j.reference) === key(paper.reference))),
  );
}

export function verifiedPayer(desk: Desk, paper: Paper) {
  const team = desk.teams.find((t) => t.id === paper.teamId);
  if (!team?.payer?.trim() || !paper.customer.trim()) return;
  const approved = approvedTeams(desk.teams, paper.customer, desk.settings.aliases);
  if (
    (approved.length === 1 && approved[0].id === team.id) ||
    desk.settings.confirmations?.some((c) => c.reference === paper.reference && c.note.trim())
  )
    return team;
}

// A nonblank change to matchEvidence asks save_paper to bind the current
// QuickBooks destination. A payer confirmation is never proof of a machine.
const payerMarker = 'QuickBooks payer reconfirmed · ';
export function machineEvidence(paper: Paper) {
  return paper.matchEvidence
    ?.split('\n')
    .filter((line) => !line.startsWith(payerMarker))
    .join('\n');
}
export function confirmPayerEvidence(paper: Paper, payer: string, revision: number) {
  return [paper.matchEvidence, payerMarker + payer.replace(/[\r\n]/g, ' ') + ' · revision ' + revision]
    .filter(Boolean)
    .join('\n');
}
