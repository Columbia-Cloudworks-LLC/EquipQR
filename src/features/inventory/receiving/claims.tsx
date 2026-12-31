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
