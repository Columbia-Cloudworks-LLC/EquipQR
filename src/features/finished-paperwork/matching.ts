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
