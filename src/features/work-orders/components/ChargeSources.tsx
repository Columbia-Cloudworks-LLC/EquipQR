import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Field } from '@/features/inventory/receiving/Controls';
import { command } from '@/features/inventory/receiving/client';
import { refreshStockViews } from '@/features/inventory/utils/refreshPartViews';
import { beginSubmission } from '@/utils/replayKey';
import type { WorkOrderCost } from '../types/workOrderCosts';
import type { WorkOrderCostItem } from '../hooks/useWorkOrderCostsState';

const allocations = z.object({
  lines: z.record(z.string(), z.array(z.object({ tag: z.string(), bin: z.string(), qty: z.number() }))),
  bins: z.array(z.string()),
});
type Allocations = z.infer<typeof allocations>;
export function useChargeAllocations(org: string, work: string, enabled: boolean) {
  return useQuery({
    queryKey: ['work-allocations', org, work],
    enabled: enabled && !!org,
    retry: false,
    queryFn: async () => allocations.parse(await command(org, '', 'work_allocations', { work })),
  });
}

export function describeSources(lines: Allocations['lines'][string]) {
  if (!lines.length) return 'Original bin unknown';
  return lines.map((s) => s.bin + ' / ' + s.tag + ' × ' + s.qty).join(' · ');
}

export function ChargeSources({
  data,
  costs,
  edits,
  org,
  canReturn,
}: {
  data: Allocations;
  costs: WorkOrderCost[];
  edits: WorkOrderCostItem[];
  org: string;
  canReturn: boolean;
}) {
  const [selected, select] = useState('');
  const [qty, setQty] = useState('1');
  const [bin, setBin] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const cache = useQueryClient();
  const navigate = useNavigate();
  const tracked = costs.filter((c) => data.lines[c.id]);
  if (!tracked.length) return null;
  async function receive(c: WorkOrderCost) {
    const params = {
      work: c.work_order_id,
      cost: c.id,
      updated: c.updated_at,
      qty: Number(qty),
      bin,
      reason: reason.trim(),
    };
    const submission = beginSubmission(['work_return', org, params]);
    setBusy(true);
    setError('');
    try {
      await command(org, '', 'work_return', { ...params, request: submission.requestId });
      submission.acknowledge();
      refreshStockViews(cache, org);
      void cache.invalidateQueries({ queryKey: ['work-order-costs', c.work_order_id] });
      void cache.invalidateQueries({ queryKey: ['work-order-costs-subtotal'] });
      navigate(
        '/dashboard/inventory/receiving?job=' +
          submission.requestId +
          '&view=Count&lot=' +
          submission.requestId
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not record return.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <section aria-label="Issued stock" className="space-y-2 rounded-lg border p-3 text-sm">
      <strong>Issued stock</strong>
      <p>
        For recorded picks, reduce or remove a charge to restore the last source shown first. Use Add from
        inventory for more units.
      </p>
      {tracked.map((c) => {
        const draft = edits.find((s) => s.id === c.id);
        const untraced = !data.lines[c.id].length;
        return (
          <div key={c.id} className="space-y-1 border-t pt-2">
            <p className="font-medium">
              {c.description} · {describeSources(data.lines[c.id])}
            </p>
            {draft && draft.quantity > c.quantity && (
              <p role="alert">Pick additional units using Add from inventory.</p>
            )}
            {untraced && (
              <p>
                This older charge has no recorded source. Count the parts in a receiving bin before reducing
                the charge.
                {!canReturn && ' Save or cancel other edits to reconcile this charge.'}
              </p>
            )}
            {!untraced && (!draft || draft.quantity < c.quantity) && (
              <p>
                Saving will restore {c.quantity - (draft?.quantity ?? 0)} to the original stock. For a
                physical return, cancel edits and receive it for inspection.
              </p>
            )}
            {canReturn &&
              (selected !== c.id ? (
                <Button
                  type="button"
                  disabled={busy}
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    select(c.id);
                    setQty('1');
                    setBin('');
                    setError('');
                    setReason('');
                  }}
                >
                  {untraced ? 'Reconcile in Receiving' : 'Receive physical return'}
                </Button>
              ) : (
                <fieldset disabled={busy} className="space-y-2">
                  <p>
                    This reduces the charge immediately and holds the returned part in Receiving until it is
                    inspected and placed.
                  </p>
                  <Field
                    label={untraced ? 'Units to reconcile' : 'Units returned'}
                    type="number"
                    min={1}
                    value={qty}
                    onChange={setQty}
                  />
                  <Field label="Receiving bin" options={['', ...data.bins]} value={bin} onChange={setBin} />
                  <Field label="Condition and reason" value={reason} onChange={setReason} maxLength={500} />
                  {error && <p role="alert">{error}</p>}
                  <Button type="button" variant="ghost" onClick={() => select('')}>
                    Cancel return
                  </Button>
                  <Button
                    type="button"
                    disabled={
                      !bin || !reason.trim() || !Number.isSafeInteger(+qty) || +qty < 1 || +qty > c.quantity
                    }
                    onClick={() => void receive(c)}
                  >
                    Reduce charge and inspect
                  </Button>
                </fieldset>
              ))}
          </div>
        );
      })}
    </section>
  );
}
