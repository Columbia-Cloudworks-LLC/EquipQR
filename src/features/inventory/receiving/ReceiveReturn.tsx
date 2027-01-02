import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Check, Field, grid, panel } from './Controls';
import { stockNow, type Work, type Lot } from './model';

export function ReceiveReturn({ w, l }: { w: Work; l: Lot }) {
  const { shipped, returned, actual } = stockNow(l);
  const [qty, setQty] = useState('');
  const [bin, setBin] = useState('');
  const [inspection, setInspection] = useState('');
  const [refund, setRefund] = useState('');
  const [cost, setCost] = useState('');
  const [checked, setChecked] = useState(false);
  const valid =
    Number.isSafeInteger(Number(qty)) &&
    +qty > 0 &&
    +qty <= shipped &&
    w.data.bins.includes(bin) &&
    !!inspection.trim() &&
    [refund, cost].every((x) => /^[0-9]{1,10}(\.[0-9]{1,2})?$/.test(x));
  const receive = () => {
    if (
      !valid ||
      !checked ||
      !window.confirm(
        'Receive ' +
          qty +
          ' ' +
          l.unit +
          ' into hold at ' +
          bin +
          ' and record a $' +
          refund +
          ' refund and $' +
          cost +
          ' in extra costs?'
      )
    )
      return;
    void w.send('return', {
      id: l.id,
      version: l.version,
      qty: Number(qty),
      bin,
      inspection: inspection.trim(),
      refund,
      cost,
      confirmed: 'yes',
    });
  };
  return (
    <section className={panel}>
      <p>
        {shipped} {l.unit} still shipped · {returned} returned · Net after returns ${actual.toFixed(2)}
      </p>
      {l.returns?.map((r) => (
        <p key={r.receipt}>
          <Link
            className="underline"
            to={'/dashboard/inventory/receiving?job=' + r.receipt + '&view=Decisions&lot=' + r.receipt}
          >
            Open return · {r.qty} {l.unit} · {r.bin} · {r.title} / {r.tag ?? r.receipt}
          </Link>{' '}
          · {r.inspection} · Refund ${r.refund.toFixed(2)} · Additional costs ${r.cost.toFixed(2)}
        </p>
      ))}
      {shipped > 0 && w.data.canReleaseSale && (
        <details className="space-y-3">
          <summary className="cursor-pointer font-medium">Receive a return</summary>
          <p>
            Record only units physically received. They start on hold in a separate linked receipt. Enter 0 if
            there was no refund or extra cost. Exclude costs already deducted from proceeds.
          </p>
          <div className={grid}>
            <Field
              label={'Units returned (up to ' + shipped + ')'}
              value={qty}
              type="number"
              min={1}
              onChange={setQty}
            />
            <Field label="Return bin" value={bin} options={['', ...w.data.bins]} onChange={setBin} />
            <Field label="Return inspection" value={inspection} onChange={setInspection} maxLength={500} />
            <Field label="Refund ($)" type="number" min={0} step="0.01" value={refund} onChange={setRefund} />
            <Field
              label="Additional return costs ($)"
              type="number"
              step="0.01"
              min={0}
              value={cost}
              onChange={setCost}
            />
          </div>
          {valid && (
            <p>
              After this return · {shipped - Number(qty)} still shipped · Net $
              {(actual - Number(refund) - Number(cost)).toFixed(2)}
            </p>
          )}
          <Check label="I checked the returned units and refund" checked={checked} onChange={setChecked} />
          <Button disabled={!valid || !checked || w.busy || !w.online} onClick={receive}>
            Record return
          </Button>
        </details>
      )}
    </section>
  );
}
