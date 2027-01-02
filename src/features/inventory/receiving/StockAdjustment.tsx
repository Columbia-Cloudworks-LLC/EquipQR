import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { SourcePicker, useSourcePick, type Stock } from './SourcePicker';
import { Button } from '@/components/ui/button';
import { beginSubmission } from '@/utils/replayKey';
import { refreshStockViews } from '../utils/refreshPartViews';
import type { Payload } from './model';
import { command } from './client';
import { Field, row } from './Controls';

export function StockAdjustment({
  org,
  item,
  data,
  close,
  initial,
}: {
  org: string;
  item: string;
  data: Stock;
  close: () => void;
  initial?: 'found' | 'pick';
}) {
  const cache = useQueryClient();
  const navigate = useNavigate();
  const [found, setFound] = useState(initial === 'found');
  const pick = useSourcePick(data, initial === 'pick');
  const [bin, setBin] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [serial, setSerial] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const ready = found
    ? data.bins.includes(bin) &&
      reason.trim() &&
      Number.isSafeInteger(+quantity) &&
      +quantity > 0 &&
      (!serial.trim() || +quantity === 1)
    : pick.total > 0 && !pick.invalid;
  async function save() {
    if (!ready || busy) return;
    const op = found ? 'found' : 'pick';
    const params: Payload = found
      ? { item, bin, qty: Number(quantity), reason: reason.trim(), serial: serial.trim() }
      : { item, reason: reason.trim(), sources: pick.lines };
    const intent = beginSubmission([op, org, params]);
    setBusy(true);
    setError('');
    try {
      await command(org, '', op, { ...params, request: intent.requestId });
      intent.acknowledge();
      refreshStockViews(cache, org);
      close();
      if (found)
        navigate(
          '/dashboard/inventory/receiving?job=' + intent.requestId + '&view=Count&lot=' + intent.requestId
        );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Check the connection and retry.');
      void cache.invalidateQueries({ queryKey: ['pick-sources', org, item] });
    } finally {
      setBusy(false);
    }
  }
  return (
    <fieldset className="space-y-3 text-sm" disabled={busy}>
      <div className={row}>
        <Button aria-pressed={!found} variant={found ? 'outline' : 'default'} onClick={() => setFound(false)}>
          Pick stock
        </Button>
        <Button aria-pressed={found} variant={found ? 'default' : 'outline'} onClick={() => setFound(true)}>
          Receive a find
        </Button>
      </div>
      {found ? (
        <>
          <p>
            Start a receipt for newly found stock. Check existing holds first. Units become available after
            approval and label verification.
          </p>
          <Field label="Found in bin" value={bin} onChange={setBin} options={['', ...data.bins]} />
          <Field
            label={'Quantity found (' + data.unit + ')'}
            type="number"
            min={1}
            value={quantity}
            onChange={setQuantity}
          />
          <Field label="Serial number, if present" value={serial} onChange={setSerial} />
          {serial.trim() && Number(quantity) !== 1 && <p role="alert">Use one tag per serial number.</p>}
        </>
      ) : (
        <SourcePicker pick={pick} quick={initial === 'pick'} />
      )}
      <Field
        label={found ? 'Reason for receiving' : 'Reason (optional)'}
        value={reason}
        onChange={setReason}
        maxLength={500}
      />
      {error && <p role="alert">{error}</p>}
      <div className={row}>
        <Button variant="outline" onClick={close}>
          Cancel
        </Button>
        <Button disabled={!ready || busy} onClick={() => void save()}>
          {found ? 'Create receipt and inspect' : 'Confirm pick · ' + pick.total}
        </Button>
      </div>
    </fieldset>
  );
}
