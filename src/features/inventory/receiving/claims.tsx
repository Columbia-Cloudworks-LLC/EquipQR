import { marks, normalized, type Fields, type Lot, type Snapshot } from './model';

type Claim = NonNullable<Snapshot['priorLots']>[number];

const placeholders = new Set([
  'na',
  'none',
  'unknown',
  'tbd',
  'unsure',
  'unverified',
  'missing',
  'notknown',
  'notapplicable',
]);

export function deliveryRef(value?: string | null) {
  const ref = normalized(value);
  return ref.length >= 3 && ref.length <= 120 && !placeholders.has(ref) ? ref : '';
}

// Build the same index once per snapshot for a manifest or bulk review.
const indexes = new WeakMap<Claim[], Map<string, Claim[]>>();
function claimsFor(lots: Claim[]) {
  const existing = indexes.get(lots);
  if (existing) return existing;
  const index = new Map<string, Claim[]>();
  const add = (key: string, lot: Claim) => {
    const candidates = index.get(key);
    if (candidates) candidates.push(lot);
    else index.set(key, [lot]);
  };
  for (const lot of lots) {
    add('tag:' + (normalized(lot.tag) || lot.tag.trim().toUpperCase()), lot);
    if (lot.restricted) {
      if (lot.item) add('item:' + lot.item, lot);
      for (const key of new Set(lot.keys)) add(key, lot);
    }
  }
  indexes.set(lots, index);
  return index;
}

export function conflictingLot(data: Snapshot, fields: Fields, lot?: Lot) {
  if (!data.priorLots?.length) return;
  const index = claimsFor(data.priorLots);
  const tag = lot?.tag ?? fields.tag ?? '';
  const ref = deliveryRef(fields.delivery);
  const keys = [
    'tag:' + (normalized(tag) || tag.trim().toUpperCase()),
    'item:' + (lot?.item || fields.item),
    ...marks.map((k) => normalized(fields[k])),
  ];
  for (const key of keys) {
    const hit = index.get(key)?.find((other) => {
      const prior = deliveryRef(other.delivery);
      if (lot?.claimed_at && prior && other.claimed > lot.claimed_at) return false;
      return !ref || ref === prior;
    });
    if (hit) return hit;
  }
}

type SerialClaim = {
  id?: string;
  job?: string;
  title?: string;
  bin?: string;
  tag: string;
  serial?: string | null;
  item?: string | null;
  keys: string[];
};

export function serialClaim(line: Fields): SerialClaim {
  return {
    tag: line.tag,
    bin: line.bin,
    item: line.item,
    serial: line.serial,
    keys: marks.map((k) => normalized(line[k])).filter(Boolean),
  };
}

// The serial belongs to the physical unit. A delivery reference or an
// alternate-group membership must never create a second unit.
export function duplicateSerial(data: Snapshot, line: Fields, earlier: SerialClaim[] = []) {
  const key = normalized(line.serial);
  if (!key || (line.quantity?.trim() && Number(line.quantity) === 0)) return;
  const current = serialClaim(line);
  const same = (other: SerialClaim) =>
    normalized(other.serial) === key &&
    (current.item && other.item
      ? current.item === other.item
      : !current.keys.length || !other.keys.length || current.keys.some((k) => other.keys.includes(k)));
  const local = data.lots.find(
    (l) => l.id !== line.id && l.qty !== 0 && same({ ...serialClaim(l.data), item: l.item })
  );
  if (local) return { id: local.id, tag: local.tag, bin: local.bin, keys: [] };
  return data.priorLots?.find(same) ?? earlier.find(same);
}

export function SerialWarning({ match, job }: { match: SerialClaim; job: string }) {
  const label = [match.title, match.tag, match.bin].filter(Boolean).join(' · ');
  return (
    <p role="alert">
      Duplicate serial.{' '}
      {match.id ? (
        <a
          className="underline"
          target="_blank"
          rel="noreferrer"
          href={
            '/dashboard/inventory/receiving?job=' + (match.job ?? job) + '&view=Decisions&lot=' + match.id
          }
        >
          Review {label}
        </a>
      ) : (
        <>Check the earlier row {label}</>
      )}
      . Recount, move or return the original unit.
    </p>
  );
}

export function ClaimWarning({ match }: { match: Claim }) {
  return (
    <p role="alert">
      <a
        className="underline"
        target="_blank"
        rel="noreferrer"
        href={'/dashboard/inventory/receiving?job=' + match.job + '&view=Decisions&lot=' + match.id}
      >
        Review {match.title} · {match.tag}
      </a>
      . Resume that lot or enter a distinct delivery reference for separate stock.
    </p>
  );
}

export function verifiedIdentity(l: Lot, decision: Fields, direct: boolean) {
  const maker = normalized(decision.identityManufacturer);
  const expected = normalized(l.data.manufacturer);
  return (
    direct &&
    maker.length >= 2 &&
    /[a-z]/.test(maker) &&
    !placeholders.has(maker) &&
    !placeholders.has(normalized(decision.identityEvidence)) &&
    (!expected || expected === maker)
  );
}
