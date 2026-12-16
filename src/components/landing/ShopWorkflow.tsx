import { useState } from 'react';
import { ArrowRight, CheckCircle2, ClipboardList, RotateCcw, ScanLine, Wrench } from 'lucide-react';
import { sampleTag } from '@/lib/landingImage';
import { Link } from 'react-router-dom';

const steps = [
  { title: 'Scan the tag', copy: 'Open the right machine and check its last service.' },
  { title: 'Log the repair', copy: 'Put labor and parts on the job while you’re still at the machine.' },
  { title: 'Hand it to the office', copy: 'The service manager sees the job and can review each line for billing.' },
];

export function ShopWorkflow({ full = false }: { full?: boolean }) {
  const [step, setStep] = useState(0);
  const [hours, setHours] = useState('1.5');
  const [parts, setParts] = useState('1');

  function advance() {
    if (step === 2) {
      setHours('1.5');
      setParts('1');
      setStep(0);
    } else {
      setStep(step + 1);
    }
  }

  return (
    <section className="shop-block shop-workflow" id="how-it-works">
      <div className="shop-wrap shop-split">
        <div>
          <p className="shop-eyebrow">How it works</p>
          <h2>Built for the shop floor.</h2>
          <p>Try a 30-second repair ticket. Your tech has a leaking hydraulic hose on excavator EX-014.</p>
          <ol aria-label="How EquipQR works" className="shop-steps">
            {steps.map(({ title, copy }, index) => (
              <li key={title} aria-current={step === index ? 'step' : undefined}>
                <span>0{index + 1}</span>
                <div><h3>{title}</h3><p>{copy}</p></div>
              </li>
            ))}
          </ol>
          {!full && <Link className="shop-link" to="/how-it-works">See setup and offline use <ArrowRight aria-hidden /></Link>}
        </div>
        <div className="shop-demo">
          <div className="shop-ticket">
            <div className="shop-ticket-bar">
              <span>Sample work order</span>
              <span>0{step + 1} / 03</span>
            </div>
            <div aria-live="polite" aria-atomic="true">
              <h3>{step === 2 ? 'Ready for review' : 'EX-014 · Cat 336F'}</h3>
              <p>{step === 2 ? 'WO-1042 · EX-014 · Cat 336F' : 'S/N CAT0336FCRKB01234 · 4,812 hrs'}</p>
              {step === 0 && (
                <div className="shop-scan">
                  <img alt="Sample QR code for this walkthrough" src={sampleTag(window.location.hostname)} width={111} height={111} loading="lazy" />
                  <span>EX-014</span>
                </div>
              )}
              {step === 1 && (
                <>
                  <p className="shop-ticket-note"><ClipboardList aria-hidden /> Last service · 4,750 hrs · Oil and filters</p>
                  <h4>Replace hydraulic hose</h4>
                  <div className="shop-fields">
                    <label>Labor (hours)
                      <select value={hours} onChange={event => setHours(event.target.value)}>
                        {['0.5', '1', '1.5', '2', '2.5', '3'].map(n => <option key={n}>{n}</option>)}
                      </select>
                    </label>
                    <label>Hoses used
                      <select value={parts} onChange={event => setParts(event.target.value)}>
                        {['1', '2', '3'].map(n => <option key={n}>{n}</option>)}
                      </select>
                    </label>
                  </div>
                </>
              )}
              {step === 2 && (
                <>
                  <p className="shop-ticket-note"><CheckCircle2 aria-hidden /> Hydraulic hose replaced</p>
                  <dl>
                    <div><dt>Labor</dt><dd>{hours} hr</dd></div>
                    <div><dt>Hydraulic hose · ½ in</dt><dd>Qty {parts}</dd></div>
                  </dl>
                </>
              )}
            </div>
            <button className="shop-button" type="button" onClick={advance}>
              {step === 0 && <><ScanLine aria-hidden /> Scan sample tag</>}
              {step === 1 && <><Wrench aria-hidden /> Log labor and parts</>}
              {step === 2 && <><RotateCcw aria-hidden /> Try again</>}
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}

const columns = ['Paper & spreadsheets', 'Dealer / ERP software', 'EquipQR'];
const rows = [
  ['Setup', 'Make a sheet or print forms', 'May need a rollout and training', 'Add one machine or import a CSV'],
  ['At the machine', 'Find the folder, then retype notes', 'Often built around a desk terminal', 'Scan a tag and log the job by phone'],
  ['Commitment', 'Pay for supplies and admin time', 'Depends on the vendor contract', '$0 per month, cancel anytime'],
  ['System access', 'No integration needed', 'May need an accounting connection', 'Works on its own'],
  ['Taking records out', 'Gather binders and reconcile files', 'Formats vary by vendor', 'Self-serve CSV and Excel downloads'],
];

export function ShopComparison() {
  return (
    <section className="shop-block shop-compare" id="comparison">
      <div className="shop-wrap">
        <p className="shop-eyebrow">Side by side</p>
        <h2>What changes in the yard?</h2>
        <table>
          <caption className="sr-only">Compare shop record systems</caption>
          <thead><tr><th scope="col">Shop task</th>{columns.map(col => <th scope="col" key={col}>{col}</th>)}</tr></thead>
          <tbody>
            {rows.map(([label, ...values]) => (
              <tr key={label}>
                <th scope="row">{label}</th>
                {values.map((value, i) => <td key={columns[i]}><span aria-hidden>{columns[i]}</span>{value}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
