import { conflictingLot } from './claims';
import { proposal, missingPacket } from './economics';
import { arrayToCsv } from '@/utils/exportUtils';
import {
  allocation,
  listingIdentity,
  variance,
  completeCosts,
  saleOptions,
  summarize,
  stockNow,
  type Lot,
  type Job,
  type Snapshot,
} from './model';
export function closeout(job: Job, data: Snapshot, online: boolean, container = '') {
  const open = job.containers.filter((c) => !job.closed.includes(c));
  const unchecked = data.lots.filter((l) => !l.approved_at || l.label !== 'verified' || l.qty == null).length;
  const sourceRows = (data.sheets ?? []).flatMap((sheet) => {
    const rows = sheet.rows.length
      ? sheet.rows
      : Array.from({ length: sheet.remaining }, () => ({
          origin: undefined,
          originalTag: undefined,
          editor: undefined,
          rowId: undefined,
          row: 0,
          source: '',
          tag: '',
          state: 'pending' as const,
          reason: 'Reopen the original manifest to identify this row',
        }));
    return rows
      .filter((r) => !container || !r.source || r.source === container)
      .map((r) => ({
        ...r,
        // Older snapshots recorded a replaced draft as a special skip.
        state: r.state === 'skipped' && r.reason.startsWith('Sheet replaced · ') ? 'superseded' : r.state,
        counter: r.origin ?? (sheet.handoffAt ? sheet.fromName : undefined) ?? sheet.name,
        archived: sheet.archived ?? false,
        assignee: sheet.name,
        handoff: sheet.handoffAt ?? '',
        handoffReason: sheet.handoffReason ?? '',
        revision: sheet.revision,
        saved: sheet.saved ?? '',
      }));
  });
  const conflicts = data.lots.flatMap((l) => {
    const prior = conflictingLot(data, l.data, l);
    return prior && (!container || l.container === container)
      ? [{ id: l.id, tag: l.tag, summary: l.tag + ' · check ' + prior.title + ' / ' + prior.tag }]
      : [];
  });
  const blockers = [
    !online && 'Reconnect to verify the latest totals.',
    online && !data.asOf && 'Refresh to verify the latest counts.',
    conflicts.length && 'Review each conflicting tag before closing the receipt.',
    data.otherPending && 'Finish or take over outstanding rows from other counters in Setup.',
    (data.remaining || sourceRows.some(r => r.state === 'pending' || r.state === 'failed')) &&
      'Resolve the unposted or failed rows in Manifest.',
    open.length && 'Close the remaining containers in Setup.',
    data.devices.length && 'Sign off the remaining devices in Count.',
    unchecked && 'Approve counts in Decisions and verify the labels.',
    !data.lots.length && 'No lots recorded. Reopen a container in Setup and receive at least one lot.',
  ].filter((message): message is string => typeof message === 'string');
  const final = blockers.length === 0;
  return {
    blockers,
    activeRows: sourceRows.filter((r) => !r.archived && r.state !== 'superseded'),
    sourceRows,
    conflicts,
    status: final ? 'Final' : 'Preliminary',
    open,
    devices: data.devices.length,
    unchecked,
    asOf: data.asOf ?? 'Unavailable',
    people: data.people ?? {},
    closed: job.closed,
  };
}
type Status = ReturnType<typeof closeout>;
export function sourceCsv(title: string, status: Status) {
  return arrayToCsv(
    [
      'Receipt',
      'Report status',
      'Sheet status',
      'Original counter',
      'Current assignee',
      'Row ID',
      'Original tag',
      'Last editor',
      'Handoff time',
      'Handoff reason',
      'Sheet revision',
      'Last saved',
      'Original row',
      'Source',
      'Tag',
      'Outcome',
      'Reason',
    ],
    status.sourceRows.map((r) => [
      title,
      status.status,
      r.archived || r.state === 'superseded' ? 'Replaced' : 'Active',
      r.counter,
      r.assignee,
      r.rowId ?? '',
      r.originalTag ?? r.tag,
      r.editor ?? r.counter,
      r.handoff,
      r.handoffReason,
      r.revision,
      r.saved,
      String(r.row || ''),
      r.source,
      r.tag,
      r.state,
      r.reason,
    ])
  );
}

const balanceColumns = [
  'Available now',
  'Issued',
  'Awaiting labels',
  'Reserved for shop',
  'Reserved for sale',
  'Sold awaiting shipment',
  'Shipped less returns',
  'Returned',
  'Refunds',
  'Return costs',
];
const balanceCells = (s: ReturnType<typeof stockNow>) => [
  s.available,
  s.issued,
  s.awaiting,
  s.reserved,
  s.forSale,
  s.toShip,
  s.shipped,
  s.returned,
  s.refund.toFixed(2),
  s.costs.toFixed(2),
];

// Receipt-wide totals appear only once, even for multiple units of measure.
// A source-only export has an empty physical row, never a synthetic lot.
function withSource(status: Status | undefined, title: string, columns: string[], rows: string[][]) {
  const source = status?.activeRows ?? [];
  const superseded = (status?.sourceRows.length ?? 0) - source.length;
  const counts = ['posted', 'skipped', 'failed', 'pending'].map((state) =>
    String(source.filter((r) => r.state === state).length)
  );
  const exceptions = source
    .filter((r) => r.state !== 'posted')
    .map((r) => [r.counter, r.source, 'row ' + (r.row || '?'), r.tag, r.state, r.reason].join(' · '));
  const extra = [
    String(source.length),
    ...counts,
    String(superseded),
    exceptions.join(' / '),
    status?.conflicts.map((c) => c.summary).join(' / ') ?? '',
  ];
  if (!rows.length && (source.length || superseded))
    rows.push(
      columns.map((c) =>
        c === 'Report status' ? (status?.status ?? 'Preliminary') : c === 'Receipt' ? title : ''
      )
    );
  return arrayToCsv(
    [
      ...columns,
      'Manifest rows',
      'Manifest posted',
      'Manifest skipped',
      'Manifest failed',
      'Manifest pending',
      'Manifest superseded',
      'Manifest exceptions',
      'Conflicting receipts',
    ],
    rows.map((row, i) => row.concat(i === 0 ? extra : extra.map(() => '')))
  );
}

export function person(status: Status | undefined, id?: string | null) {
  return id ? status?.people[id] || 'Former or unknown member' : '';
}
export function decisionSummary(title: string, lots: Lot[], status: Status) {
  const summary = summarize(lots);
  const offers = lots.flatMap((l) => {
    const d = l.decision;
    if (!d || !allocation(l).sell || l.proceeds != null || !completeCosts(d)) return [];
    const best = saleOptions(l, d)[0];
    return best && best.net > allocation(l).net
      ? [l.tag + ' · ' + best.channel + ' ' + best.net.toFixed(2)]
      : [];
  });
  return withSource(
    status,
    title,
    [
      'Receipt',
      'Report status',
      'Snapshot time',
      'Containers',
      'Open containers',
      'Active devices',
      'Pending review or labels',
      'Unit',
      'Counted',
      'Shop',
      'Sale',
      'Hold',
      'Scrap',
      ...balanceColumns,
      'Avoided purchases',
      'Missing replacement costs',
      'Projected net',
      'Incomplete estimates',
      'Actual net',
      'Higher net alternatives',
      'Exceptions / next steps',
      'Priced shop lots',
      'Total shop lots',
      'Proposed only · approval required',
      'Incomplete seller packets',
    ],
    [...summary.balances].map(([unit, b]) => {
      const group = lots.filter((l) => l.unit === unit);
      const t = summarize(group);
      return [
        title,
        status.status,
        status.asOf,
        [...new Set(group.map((l) => l.container))].join(' / '),
        status.open.join(' / '),
        status.devices,
        status.unchecked,
        unit,
        b.counted,
        b.keep,
        b.sell,
        b.hold,
        b.scrap,
        ...balanceCells(b),
        !t.priced && t.unknownCost ? 'Unknown' : t.avoided.toFixed(2),
        t.unknownCost,
        t.net.toFixed(2),
        t.unknownNet,
        t.actual.toFixed(2),
        offers.filter((o) => group.some((l) => o.startsWith(l.tag + ' · '))).join(' / '),
        group
          .filter(
            (l) => !l.approved_at || allocation(l).hold || l.label !== 'verified' || variance(l) !== 'Matched'
          )
          .map((l) =>
            [l.tag, variance(l), l.decision?.reason || 'Review', l.decision?.owner || 'Unassigned'].join(
              ' · '
            )
          )
          .join(' / '),
        t.priced,
        t.priced + t.unknownCost,
        group
          .flatMap((l) => {
            const q = proposal(l);
            return q ? [l.tag + ' · ' + q.channel + ' net ' + q.net + ' · best ' + q.best] : [];
          })
          .join(' / '),
        group
          .filter((l) => missingPacket(l).length)
          .map((l) => l.tag + ' · ' + missingPacket(l).join(', '))
          .join(' / '),
      ].map(String);
    })
  );
}
function receiptUrl(job: string, lot: string) {
  const query = new URLSearchParams({ job, view: 'Decisions', lot });
  return (globalThis.location?.origin ?? '') + '/dashboard/inventory/receiving?' + query;
}

export function ownerCsv(title: string, lots: Lot[], date: string, status?: Status) {
  return withSource(
    status,
    title,
    [
      'Report status',
      'Snapshot time',
      'Container status',
      'Open containers',
      'Active devices',
      'Pending review or labels',
      'Report date',
      'Receipt',
      'Source',
      'Tote',
      'Tag',
      'SKU',
      'Part',
      'Condition',
      'Serial',
      'Intake bin',
      'Shop positions',
      'Unit',
      'Expected',
      'Counted',
      'Variance',
      'Keep',
      'Work orders',
      'Critical spares',
      'General',
      'Sale allocation',
      'Hold',
      'Scrap',
      'Fit evidence',
      'Decision',
      'Responsible',
      'Avoided cost',
      'Sale channel',
      'Comparison',
      'Comparable date',
      'Best net option',
      'Current planned reservation',
      'Current spare reservation',
      'Estimated net',
      'Actual net',
      'Sale status',
      'Listing',
      'Checked by',
      'Approved by',
      'Approval date',
      'Label',
      'Manufacturer',
      'MPN',
      'Expiry',
      'Inspection',
      'Test date',
      'Missing',
      'Manual / serial range',
      'Confidence',
      'Asking price',
      'Floor',
      'Expense detail',
      'Pickup net',
      'Bundle net',
      'Work order',
      'Proposed shop',
      'Proposed sale',
      'Proposal action',
      'Proposed by',
      'Separated from tag',
      'Original count before separation',
      'Original expected before separation',
      'Proposed channel',
      'Proposed price',
      'Proposed floor',
      'Proposed comparable',
      'Proposed comparable date',
      'Proposed expenses',
      'Proposed net',
      'Proposed options',
      'Best proposed net',
      'Approval required',
      'Missing seller details',
      'Listing brand',
      'Listing MPN',
      'Reason no MPN applies',
      'Replacement price',
      'Quote source',
      'Quote date',
      'Delivery reference',
      'Observed manufacturer',
      'Physical identity evidence',
      ...balanceColumns,
      'Original proceeds',
      'Return receipts',
      'Return links',
      'Return of',
      'Original receipt',
      'Original lot link',
      'Work order return',
    ],
    lots.map((l) => {
      const a = allocation(l);
      const d = l.decision ?? {};
      const q = proposal(l);
      return [
        status?.status ?? 'Preliminary',
        status?.asOf,
        status?.closed.includes(l.container) ? 'Closed' : 'Open',
        status?.open.join(' / '),
        status?.devices,
        status?.unchecked,
        date,
        title,
        l.container,
        l.data.tote,
        l.tag,
        l.data.sku,
        l.data.name,
        l.data.condition,
        l.data.serial,
        l.bin,
        Object.entries(l.positions)
          .map(([b, n]) => b + ' ' + n)
          .join(' / '),
        l.unit,
        l.expected,
        l.qty,
        variance(l),
        a.keep,
        d.planned,
        d.spares,
        d.keep,
        a.sell,
        a.hold,
        a.scrap,
        d.fit,
        d.reason,
        d.owner || l.proposal?.owner,
        d.replacement ? a.avoided.toFixed(2) : '',
        d.channel,
        d.comparison,
        d.asof,
        a.sell && l.proceeds == null ? saleOptions(l).map((o) => o.channel + ' ' + o.net.toFixed(2))[0] : '',
        l.reservation?.planned ?? 0,
        l.reservation?.spares ?? 0,
        a.sell && l.proceeds == null && completeCosts(d) ? a.net.toFixed(2) : '',
        l.proceeds == null ? '' : stockNow(l).actual.toFixed(2),
        l.sale_status,
        l.listing,
        person(status, l.counted_by),
        person(status, l.approved_by),
        l.approved_at,
        l.label,
        l.data.manufacturer,
        l.data.mpn,
        l.data.expiry,
        d.test,
        d.testedOn,
        d.missing,
        d.manual,
        d.confidence,
        d.price,
        d.floor,
        a.sell
          ? ['fees', 'shipping', 'packing', 'labour'].map((k) => k + ' ' + (d[k] || 'unknown')).join(' / ')
          : '',
        d.comparisonLocal,
        d.comparisonBundle,
        d.workOrder,
        l.proposal ? allocation(l, l.proposal).keep : '',
        l.proposal ? allocation(l, l.proposal).sell : '',
        l.proposal?.reason,
        person(status, l.proposed_by),
        l.split_from,
        l.original_qty,
        l.original_expected,
        q?.channel,
        q?.asking,
        q?.floor,
        q?.comparison,
        q?.date,
        q?.costs,
        q?.net,
        q?.alternatives,
        q?.best,
        q ? 'Owner or administrator' : '',
        missingPacket(l).join(' / '),
        a.sell ? listingIdentity(l).brand : '',
        a.sell ? listingIdentity(l).mpn : '',
        a.sell ? listingIdentity(l).reason : '',
        d.replacement,
        d.quoteSource,
        d.quoteDate,
        l.data.delivery,
        d.identityManufacturer,
        d.identityEvidence,
        ...balanceCells(stockNow(l)),
        l.proceeds,
        l.returns
          ?.map(
            (r) =>
              [r.title, r.tag ?? r.receipt].filter(Boolean).join(' / ') +
              ' · ' +
              r.at +
              ' · ' +
              r.qty +
              ' to ' +
              r.bin +
              ' · ' +
              r.inspection +
              ' · refund ' +
              r.refund.toFixed(2) +
              ' · cost ' +
              r.cost.toFixed(2)
          )
          .join(' / '),
        l.returns?.map((r) => receiptUrl(r.receipt, r.receipt)).join(' | '),
        l.returnOf?.tag,
        l.returnOf?.title,
        l.returnOf && receiptUrl(l.returnOf.job, l.returnOf.lot),
        l.data.workOrder &&
          (globalThis.location?.origin ?? '') +
            '/dashboard/work-orders/' +
            encodeURIComponent(l.data.workOrder),
      ].map((v) => String(v ?? ''));
    })
  );
}
