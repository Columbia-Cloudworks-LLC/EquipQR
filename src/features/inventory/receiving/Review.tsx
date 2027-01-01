import { SerialWarning, duplicateSerial, ClaimWarning, conflictingLot, verifiedIdentity } from './claims';
import { ReceiveReturn } from './ReceiveReturn';
import { Packing } from './Packing';
import { identityIssues, Markings } from './Identity';
import { useFields } from './useFields';
import { useFormatTimestamp } from '@/hooks/useFormatTimestamp';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { supabase } from '@/integrations/supabase/client';
import { getCompatibleEquipmentForItem } from '../services/inventoryCompatibilityService';
import {
  getEquipmentMatchingItemRules,
  getCompatibilityRulesForItem,
} from '../services/inventoryCompatibilityRulesService';
import { getAlternatesForInventoryItem } from '../services/partAlternatesService';
import { getInventoryTransactions } from '../services/inventoryService';
import { bucket, files, command } from './client';
import { Check, Field, grid, input, panel, row } from './Controls';
import {
  allocation,
  snapshot,
  completeCosts,
  saleOptions,
  saleReadiness,
  dollars,
  transitions,
  validation,
  variance,
  type Lot,
  receiptMatch,
  type Work,
  type Fields,
} from './model';
import {
  photoSizeMessage,
  usablePhoto,
  activeListing,
  listingCsv,
  productPhoto,
  sellerArchive,
} from './seller';
import { downloadCsv, downloadBlob } from '@/utils/exportUtils';

function Evidence({
  org,
  l,
  chosen,
  toggle,
}: {
  org: string;
  l: Lot;
  chosen: string[];
  toggle: (path: string) => void;
}) {
  const item = l.item ?? '';
  const fit = useQuery({
    queryKey: ['receipt-fit', org, item],
    enabled: !!item,
    queryFn: async () => {
      const [direct, rules, alts, history, machines] = await Promise.all([
        getCompatibleEquipmentForItem(org, item),
        getCompatibilityRulesForItem(org, item),
        getAlternatesForInventoryItem(org, item),
        getInventoryTransactions(org, item, { limit: 10 }),
        getEquipmentMatchingItemRules(org, item),
      ]);
      return { direct, rules, alts, history, machines };
    },
  });
  const [quality, setQuality] = useState<Record<string, boolean>>({});
  const images = useQuery({
    queryKey: ['receipt-photos', org, l.id, l.data.photos],
    enabled: !!l.data.photos,
    staleTime: 240000,
    queryFn: async () => {
      const result = await supabase.storage.from(bucket).createSignedUrls(files(l.data.photos), 300);
      if (result.error) throw result.error;
      return result.data;
    },
  });
  return (
    <div className="space-y-2 text-sm">
      <p>
        {[
          l.data.manufacturer,
          l.data.mpn,
          l.data.serial,
          l.data.dimensions,
          l.data.expiry,
          l.data.defects,
          l.data.notes,
        ]
          .filter(Boolean)
          .join(' · ')}
      </p>
      {images.isError && <p>Evidence unavailable. Retry before approval.</p>}
      <div className={row}>
        {images.data?.map(
          (file, i) =>
            file.signedUrl && (
              <div key={file.path}>
                <a href={file.signedUrl} target="_blank" rel="noreferrer">
                  <img
                    className="h-20 w-20 rounded-md object-cover"
                    alt={'Inspection evidence ' + (i + 1)}
                    src={file.signedUrl}
                    onLoad={(e) => {
                      const ok = usablePhoto(e.currentTarget.naturalWidth, e.currentTarget.naturalHeight);
                      setQuality((old) => ({ ...old, [i]: ok }));
                    }}
                    onError={() => setQuality((old) => ({ ...old, [i]: false }))}
                  />
                </a>
                {activeListing(l) && quality[i] === false && (
                  <p role="alert" className="max-w-60">
                    {photoSizeMessage}
                  </p>
                )}
                {activeListing(l) && quality[i] && (
                  <Check
                    label={'Share photo ' + (i + 1)}
                    checked={chosen.includes(files(l.data.photos)[i])}
                    onChange={() => toggle(files(l.data.photos)[i])}
                  />
                )}
              </div>
            )
        )}
      </div>
      {!item ? (
        <p>No linked item. Confirm the physical part before releasing stock.</p>
      ) : (
        <>
          <Link className="underline" to={'/dashboard/inventory/' + item}>
            Inspect catalog record and compatibility
          </Link>
          {fit.isError && <p>Fitment records unavailable. Verify independently.</p>}
          {fit.data && (
            <>
              <p>
                Direct links ·{' '}
                {fit.data.direct.length
                  ? fit.data.direct.map((x) => (
                      <Link key={x.id} className="mr-3 underline" to={'/dashboard/equipment/' + x.id}>
                        {x.name} · Manuals and service history
                      </Link>
                    ))
                  : 'None'}
              </p>
              <p>
                Rules ·{' '}
                {fit.data.rules
                  .map((r) => [r.manufacturer, r.model, r.status, r.notes].filter(Boolean).join(' '))
                  .join(' / ') || 'None'}
              </p>
              <p>
                Machines matching rules ·{' '}
                {fit.data.machines.length === 0
                  ? 'None'
                  : fit.data.machines.map((machine) => (
                      <Link
                        className="mr-3 underline"
                        key={machine.equipment_id + machine.matched_rule_id}
                        to={'/dashboard/equipment/' + machine.equipment_id}
                      >
                        {machine.name} / {machine.serial_number || 'Serial unknown'} /{' '}
                        {machine.matched_rule_status} · Manuals and service history
                      </Link>
                    ))}
              </p>
              <p>
                Alternates ·{' '}
                {fit.data.alts
                  .map((a) => [a.group_name, a.identifier_value || a.inventory_sku, a.group_status].join(' '))
                  .join(' / ') || 'None'}
              </p>
              <p>
                Recent usage ·{' '}
                {fit.data.history.transactions
                  .filter((t) => t.change_amount < 0)
                  .map((t) => t.change_amount + ' on ' + t.created_at.slice(0, 10))
                  .join(' / ') || 'None in last 10 transactions'}
              </p>
              {((!fit.data.direct.length && !fit.data.rules.some((r) => r.status === 'verified')) ||
                fit.data.rules.some((r) => r.status !== 'verified')) && (
                <p className="font-medium text-amber-800 dark:text-amber-300">
                  Unconfirmed fit. Check the manual and serial range. A missing match does not establish
                  surplus.
                </p>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}

export function Review({ w, lot, choose }: { w: Work; lot?: Lot; choose: (id: string) => void }) {
  return (
    <div className="space-y-4">
      <label className="block text-sm font-medium">
        Select a lot to inspect or approve
        <select className={input} value={lot?.id || ''} onChange={(e) => choose(e.target.value)}>
          <option value="">Choose a lot…</option>
          {w.data.lots.map((l) => (
            <option key={l.id} value={l.id}>
              {l.tag} · {l.data.name || 'Unknown'} ·{' '}
              {l.approved_at ? 'Approved' : l.proposal ? 'Proposal ready' : variance(l)}
            </option>
          ))}
        </select>
      </label>
      {lot?.split_from && (
        <p className="text-sm">Held units from {lot.split_from} · inspect before release</p>
      )}
      {lot ? (
        <Decision key={lot.id + lot.version + (lot.balance_version || '')} w={w} l={lot} />
      ) : (
        <p>
          Review exceptions first. Leave unverified pieces on hold. Only approved shop quantities enter
          inventory.
        </p>
      )}
    </div>
  );
}

function SeparateHold({ w, l, held }: { w: Work; l: Lot; held: number }) {
  const [tag, setTag] = useState('H-' + l.tag.slice(0, 64) + '-' + l.version);
  const [reason, setReason] = useState('');
  if (held <= 0 || held === l.qty) return null;
  if (w.job.closed.includes(l.container)) return <p>Reopen {l.container} to reinspect held stock.</p>;

  return (
    <section className="space-y-2 rounded-md border p-3">
      <h3 className="font-medium">
        Reinspect {held} {l.unit} on hold
      </h3>
      <p className="text-sm">
        This gives held units their own tag. Stock already issued or reserved stays with {l.tag}. Recount the
        new lot under Lots, then print and verify the updated labels before approval.
      </p>
      <div className={grid}>
        <Field label="New hold tag" value={tag} onChange={setTag} />
        <Field label="Reinspection reason" value={reason} onChange={setReason} />
      </div>
      <Button
        variant="outline"
        disabled={!tag.trim() || tag.trim().length > 80 || !reason.trim() || !w.online || w.busy}
        onClick={() =>
          void w.send('split_hold', {
            id: l.id,
            version: l.version,
            qty: held,
            tag: tag.trim().toUpperCase(),
            reason: reason.trim(),
          })
        }
      >
        Separate held units
      </Button>
    </section>
  );
}

function Decision({ w, l }: { w: Work; l: Lot }) {
  const { formatDateTime } = useFormatTimestamp();
  const [d, set] = useState<Fields>(
    l.decision ??
      l.proposal ?? { keep: '0', planned: '0', spares: '0', sell: '0', scrap: '0', channel: 'eBay' }
  );
  const [reason, setReason] = useState('');
  const [listing, setListing] = useState(l.listing || '');
  const [proceeds, setProceeds] = useState('');
  const patch = (p: Fields) => set({ ...d, ...p });
  const field = useFields(d, patch);
  const check = (key: string, label: string) => (
    <Check label={label} checked={d[key] === 'true'} onChange={(v) => patch({ [key]: String(v) })} />
  );
  const a = allocation(l, d);
  const orders = useQuery({
    queryKey: ['receiving-open-orders', w.org, w.user],
    enabled: Number(d.planned) > 0 && !l.approved_at && w.online,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('work_orders')
        .select('id,title,equipment_id')
        .eq('organization_id', w.org)
        .eq('is_historical', false)
        .not('status', 'in', '(completed,cancelled)')
        .order('created_date', { ascending: false });
      if (error) throw error;
      return data;
    },
  });
  const order = orders.data?.find((o) => o.id === d.workOrder);
  const identity = !!identityIssues(w, l).length;
  const item = w.catalog.find((i) => i.id === l.item);
  const duplicate = !l.approved_at && duplicateSerial(w.data, { ...l.data, id: l.id, item: l.item ?? '' });
  const conflict = conflictingLot(w.data, l.data, l);
  const verified = verifiedIdentity(l, d, !!item && receiptMatch(item, { sku: d.identityEvidence }).direct);
  const blocked =
    (duplicate ? 'Resolve the repeated serial before approval.' : '') ||
    (conflict ? 'Check delivery in Count before approval.' : '') ||
    validation(l, d) ||
    (identity && (a.keep || a.sell) && !verified
      ? 'Record the actual manufacturer and a full number belonging to the linked part. Keep unresolved stock on hold.'
      : '') ||
    (Number(d.planned) > 0 && !order ? 'Select a current work order.' : '');
  const offers = saleOptions(l, d);
  const ownerRequired = !!a.sell && !w.data.canReleaseSale;
  const base = { id: l.id, version: l.version };
  const send = (action: string, args: Fields) => void w.send(action, { ...base, ...args });
  const decision = Object.fromEntries(
    Object.entries(d).filter(([k, v]) => v.trim() !== '' && (k !== 'workOrder' || Number(d.planned) > 0))
  );
  const review = () => {
    if (
      window.confirm(
        'Approve ' +
          l.tag +
          '? Add ' +
          a.keep +
          ' ' +
          l.unit +
          ' to shop stock and reserve ' +
          a.sell +
          ' for sale.'
      )
    )
      void w.send('approve', { ...base, decision: { ...decision, balanceVersion: l.balance_version ?? '' } });
  };
  const [chosen, setChosen] = useState<string[]>([]);
  const [confirmed, setConfirmed] = useState(false);
  const missing = saleReadiness(l, chosen.length);
  if (chosen.length && !confirmed) missing.push('review selected photos');
  const [releaseReason, setReleaseReason] = useState('');
  // A different session may have shipped the lot while this tab was open.
  const currentSale = async () => {
    const live = snapshot.parse(await command(w.org, w.job.id, 'read'));
    const sale = live.lots.find((entry) => entry.id === l.id);
    if (!sale || sale.version !== l.version || !activeListing(sale)) {
      await w.refresh();
      throw Error('Sale changed. Review the current status before exporting.');
    }
    return sale;
  };
  const packet = async () => downloadCsv(listingCsv(await currentSale()), 'listing-draft.csv');
  const archive = async () => {
    if (chosen.length > 12) throw Error('Select up to 12 photos per packet.');
    const images: Uint8Array[] = [];
    for (const path of chosen) {
      const result = await supabase.storage.from(bucket).download(path);
      if (result.error) throw Error('Could not read a selected photo. Check access and retry.');
      images.push(await productPhoto(result.data));
    }
    const zip = sellerArchive(await currentSale(), images);
    downloadBlob(new Blob([new Uint8Array(zip)], { type: 'application/zip' }), 'seller-packet.zip');
  };
  return (
    <div className="space-y-4">
      <section className={panel}>
        <h2 className="font-semibold">
          {l.tag} · {l.data.name || 'Unknown'} · {l.data.condition}
        </h2>
        <p>
          Received {l.qty ?? 'Uncounted'} {l.unit} · Intake {l.bin} · {variance(l)} · Label {l.label}
        </p>
        {conflict && <ClaimWarning match={conflict} />}
        {!!Object.keys(l.positions).length && (
          <p>
            Shop bins ·{' '}
            {Object.entries(l.positions)
              .map(([bin, n]) => bin + ' × ' + n)
              .join(' / ')}
          </p>
        )}
        {l.approved_at && l.label !== 'verified' && (
          <p className="font-medium text-destructive">
            Print and verify replacement labels for each destination before picking, listing or closing.
          </p>
        )}
        {!l.approved_at && (
          <Link
            className="underline"
            to={'/dashboard/inventory/receiving?job=' + w.job.id + '&view=Count&lot=' + l.id}
          >
            Identify or update condition in Count
          </Link>
        )}
        {l.data.workOrder && (
          <Link className="block underline" to={'/dashboard/work-orders/' + l.data.workOrder}>
            Original work order
          </Link>
        )}
        {l.returnOf && (
          <Link
            className="block underline"
            to={
              '/dashboard/inventory/receiving?job=' + l.returnOf.job + '&view=Decisions&lot=' + l.returnOf.lot
            }
          >
            Original shipment · {l.returnOf.tag} · {l.returnOf.title}
          </Link>
        )}
        <Markings w={w} l={l} />
        <Evidence
          org={w.org}
          l={l}
          chosen={chosen}
          toggle={(path) => {
            setConfirmed(false);
            setChosen((current) =>
              current.includes(path) ? current.filter((p) => p !== path) : [...current, path]
            );
          }}
        />
        {activeListing(l) && !!chosen.length && (
          <Check
            label="I can see the markings and condition in the selected photos"
            checked={confirmed}
            onChange={setConfirmed}
          />
        )}
        {item && (
          <p className="text-sm">
            Shop balance · {l.balance_qty ?? item.quantity_on_hand} on hand. Confirm this SKU uses {l.unit}.
          </p>
        )}
      </section>
      {duplicate && <SerialWarning match={duplicate} job={w.job.id} />}
      <fieldset className={panel} disabled={!!l.approved_at || w.busy}>
        <h2 className="font-semibold">Allocate inspected stock</h2>
        {l.label === 'pending' &&
          !l.approved_at &&
          check(
            'finalLabels',
            'Print final labels after approval. Stock stays blocked until placement is verified.'
          )}
        {a.keep > 0 && !l.approved_at && (
          <Field
            label="Shop destination"
            value={d.destination || l.bin}
            options={w.data.bins}
            onChange={(destination) => patch({ destination })}
          />
        )}
        {l.proposal && (
          <p className="text-sm">
            Saved proposal · no stock has been released. Check the quantities, variance and evidence before
            approving.
          </p>
        )}
        <p className="text-sm">
          Enter separate quantities in {l.unit}. Shop allocations are posted together. Sale, hold and scrap
          stay outside the shop balance.
        </p>
        <div className={grid}>
          {field('keep', 'General shop stock', 'number')}
          {field('planned', 'Planned repairs', 'number')}
          {field('spares', 'Critical spares', 'number')}
          {field('sell', 'Propose for sale', 'number')}
          {field('scrap', 'Retire / scrap', 'number')}
          {field('owner', 'Reviewer or next owner')}
        </div>
        <p role="status" className="rounded-md bg-muted p-3 font-medium">
          Shop {a.keep} · Sell {a.sell} · Hold {a.hold} · Scrap {a.scrap} {l.unit}
        </p>
        {!l.approved_at && (
          <p className="text-sm">
            {a.free} {l.unit} unallocated. The remainder stays on hold until separately approved.
          </p>
        )}
        {l.expected != null &&
          l.expected !== l.qty &&
          check('variance', 'I verified the count variance against the manifest')}
        <div className={grid}>
          {field('test', 'Inspection / tester / results')}
          {(identity || d.identityEvidence) && (
            <>
              {field('identityManufacturer', 'Observed manufacturer')}
              {field('identityEvidence', 'Full physical part number')}
            </>
          )}
          {field('testedOn', 'Inspection date', 'date')}
          {field('missing', 'Missing components')}
          {field('reason', 'Decision reason and next action')}
          {field('fit', 'Equipment, work order or shop need')}
          {Number(d.planned) > 0 &&
            (!l.approved_at ? (
              <label className="text-sm">
                Open work order
                <select
                  className={input}
                  value={d.workOrder ?? ''}
                  onChange={(e) => patch({ workOrder: e.target.value, fitConfirmed: 'false' })}
                >
                  <option value="">
                    {orders.isError
                      ? 'Could not load work orders'
                      : orders.isPending
                        ? 'Loading…'
                        : 'Select a repair…'}
                  </option>
                  {orders.data?.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.title} · {o.id.slice(0, 8)}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <p>Work order · {d.workOrder || 'Unlinked'}</p>
            ))}
          {order && (
            <Link className="underline" to={'/dashboard/equipment/' + order.equipment_id}>
              Review assigned equipment
            </Link>
          )}
          {field('manual', 'Manual / serial range evidence')}
          {field('replacement', 'Replacement cost per stock unit ($)', 'number')}
          {!l.item && field('cost', 'New catalog unit cost ($)', 'number')}
        </div>
        {a.keep > 0 &&
          check('fitConfirmed', 'I verified fit for the intended equipment or confirmed general shop use')}
        {a.keep > 0 &&
          ['barcode', 'mpn', 'oem', 'aftermarket', 'casting', 'alias'].some((k) => l.data[k]) && (
            <>
              <p className="text-sm">
                {['barcode', 'mpn', 'oem', 'aftermarket', 'casting', 'alias']
                  .filter((k) => l.data[k])
                  .map((k) => k + ' ' + l.data[k])
                  .join(' / ')}
              </p>
              {!identity &&
                check(
                  'register',
                  'Confirm these markings as identifiers for this part. Leave ambiguous markings on the lot only.'
                )}
            </>
          )}
        {!l.item && a.keep > 0 && (
          <>
            {check('create', 'Create a new catalog item using this SKU · ' + (l.data.sku || 'missing SKU'))}
            {check('replenish', 'Replenish this item when low (threshold 5)')}
          </>
        )}
        {l.item &&
          a.keep > 0 &&
          l.stock_version !== l.balance_version &&
          check('rechecked', 'I reconciled any stock movements since the count')}
        {Number(d.sell) > 0 && (
          <>
            <h3 className="font-semibold">Listing economics · amounts for the entire sale lot</h3>
            <div className={grid}>
              {field('channel', 'Channel', 'text', ['eBay', 'Local pickup', 'Bundle', 'Other'])}
              {field('comparison', 'Sold comparable / source')}
              {field('comparableGrade', 'Comparable condition')}
              {field('asof', 'Comparison date', 'date')}
              {field('comparisonLocal', 'Local pickup net ($)', 'number')}
              {field('comparisonBundle', 'Bundle net ($)', 'number')}
              {field('confidence', 'Confidence', 'text', ['', 'High', 'Medium', 'Low'])}
              {field('price', 'Expected sale ($)', 'number')}
              {field('floor', 'Price floor ($)', 'number')}
              {field('fees', 'Fees ($)', 'number')}
              {field('shipping', 'Seller shipping ($)', 'number')}
              {field('packing', 'Packing ($)', 'number')}
              {field('labour', 'Labor ($)', 'number')}
              {field('publicNotes', 'Public condition and test notes')}
            </div>
            {(!completeCosts(d) || !Number(d.price)) && (
              <p>Net unknown. Enter a price and all four expenses, using 0 for a confirmed zero cost.</p>
            )}
            {!!offers.length && (
              <ol>
                {offers.map((o, i) => (
                  <li key={o.channel} className={i === 0 ? 'font-semibold' : ''}>
                    {i + 1}. {o.channel} · {dollars(o.net)} net
                  </li>
                ))}
              </ol>
            )}
            {a.sell > 0 && (!l.data.photos || !l.data.dimensions || !l.data.weight) && (
              <p>
                Seller packet needs a product photo, dimensions and weight. Complete these in Count or after
                approval under Complete seller packet.
              </p>
            )}
            {completeCosts(d) && a.net <= 0 && check('loss', 'I reviewed and accept the projected loss')}
          </>
        )}
      </fieldset>
      {!l.approved_at ? (
        <div className={row}>
          <Button
            variant="outline"
            disabled={!w.online || w.busy}
            onClick={() => void w.send('propose', { ...base, decision })}
          >
            Save proposal
          </Button>
          <Button disabled={!!blocked || ownerRequired || !w.online || w.busy} onClick={review}>
            Approve allocation
          </Button>
          {ownerRequired && (
            <p className="text-sm">Save the proposal for an owner or administrator to approve this sale.</p>
          )}
          {blocked && <p className="text-sm">{blocked}</p>}
        </div>
      ) : (
        <section className={panel}>
          <p>
            Approved {formatDateTime(l.approved_at)} · {l.sale_status}
          </p>
          {l.original_qty != null && (
            <p>
              Original count before separation · {l.original_qty} {l.unit}
            </p>
          )}
          {l.reservation && (
            <div className="space-y-2">
              <p>
                Reserved · {l.reservation.planned} for planned repairs · {l.reservation.spares} critical
                spares
              </p>
              {l.reservation.planned > 0 && (
                <Button
                  variant="outline"
                  disabled={w.busy || !w.online || !(l.plannedReady ?? l.label === 'verified')}
                  onClick={() => {
                    if (
                      window.confirm(
                        'Issue ' + l.reservation?.planned + ' ' + l.unit + ' to the assigned work order?'
                      )
                    )
                      send('issue_plan', {});
                  }}
                >
                  Issue to linked work order
                </Button>
              )}
              <Field
                label="Reason for releasing reservations"
                value={releaseReason}
                onChange={setReleaseReason}
              />
              <Button
                variant="outline"
                disabled={w.busy || !w.online || !releaseReason.trim()}
                onClick={() => {
                  if (window.confirm('Release all remaining planned and critical units for general use?'))
                    send('release_reserve', { reason: releaseReason.trim() });
                }}
              >
                Release reservations
              </Button>
            </div>
          )}
          <SeparateHold w={w} l={l} held={a.hold} />
          {!!a.sell && (
            <>
              {activeListing(l) ? (
                <>
                  <Packing w={w} l={l} selected={chosen[0]} />
                  <Button
                    variant="outline"
                    disabled={w.busy || !w.online || !!missing.length}
                    onClick={() => void w.run(packet)}
                  >
                    Download listing draft
                  </Button>
                  {!!missing.length && <p>Before exporting or marking listed · {missing.join(' · ')}</p>}
                  <Button
                    variant="outline"
                    disabled={!w.online || w.busy || !!missing.length}
                    onClick={() => void w.run(archive)}
                  >
                    Download seller ZIP · {chosen.length} photos
                  </Button>
                  <p className="text-sm">
                    Only the public folder is for buyers. Check photos above before sharing. The internal slip
                    includes the pickup bin and price floor. No listing is published.
                  </p>
                </>
              ) : (
                <p>Sale history · {l.sale_status} · Listing exports are closed.</p>
              )}
              {l.sale_status === 'shipped' && <ReceiveReturn key={l.version} w={w} l={l} />}
              <div className={grid}>
                <Field
                  label="Listing ID / reference"
                  value={listing}
                  onChange={setListing}
                  disabled={l.sale_status !== 'reserved'}
                />
                <Field
                  label="Actual net proceeds ($)"
                  type="number"
                  step="any"
                  value={l.proceeds?.toString() ?? proceeds}
                  onChange={setProceeds}
                  disabled={l.sale_status !== 'listed'}
                />
              </div>
              <div className={row}>
                {transitions[l.sale_status]?.map((state) => (
                  <Button
                    key={state}
                    variant="outline"
                    disabled={
                      !w.data.canReleaseSale ||
                      w.busy ||
                      !w.online ||
                      (state === 'listed' && (!listing.trim() || !!missing.length)) ||
                      (state !== 'cancelled' && l.label !== 'verified') ||
                      (state === 'sold' && !proceeds)
                    }
                    onClick={() =>
                      send('sale', {
                        state,
                        listing,
                        proceeds,
                        sharedPhotos: chosen.join('|'),
                        photoReviewed: String(confirmed),
                      })
                    }
                  >
                    Mark {state}
                  </Button>
                ))}
              </div>
            </>
          )}
          {(l.sale_status === 'none' || w.data.canReleaseSale) &&
            ['none', 'reserved', 'returned', 'cancelled'].includes(l.sale_status) && (
              <>
                <Field label="Reversal reason" value={reason} onChange={setReason} />
                <Button
                  variant="outline"
                  disabled={!reason.trim() || !w.online || w.busy}
                  onClick={() => {
                    if (
                      window.confirm(
                        'Reverse this receipt, remove its released shop units and return it to inspection?'
                      )
                    )
                      send('reverse', { reason });
                  }}
                >
                  Reverse for reinspection
                </Button>
              </>
            )}
        </section>
      )}
    </div>
  );
}
