import { ArrowRight, Check, Download, FileSpreadsheet, LockKeyhole } from 'lucide-react';
import { Link } from 'react-router-dom';

export const founderEmail = 'nicholas.king@columbiacloudworks.com';

export function StartFree() {
  return (
    <Link className="shop-button" to="/auth?tab=signup">
      Start Free <ArrowRight size={20} aria-hidden />
    </Link>
  );
}

export function ShopClose() {
  return (
    <section className="shop-close">
      <div className="shop-wrap">
        <div>
          <h2>Start with one machine.</h2>
          <p>Add it, print the tag and scan it today. No long-term contract. Direct US support.</p>
        </div>
        <StartFree />
      </div>
    </section>
  );
}

export function FieldProof({ full = false }: { full?: boolean }) {
  return (
    <section id="customers" className="shop-block shop-proof">
      <div className="shop-wrap shop-split">
        <div id="about">
          <p className="shop-eyebrow">Field proof &nbsp; / &nbsp; Giddings, Texas</p>
          <h2>3-A Equipment</h2>
          <p>Before the switch, the crew tracked preventive maintenance on paper. Now a scan at drop-off brings up past inspections and shows the next tech what was checked.</p>
          <ul className="shop-stats" aria-label="Customer results">
            <li><strong>100%</strong>Field adoption</li>
            <li><strong>50%</strong>Faster work order close</li>
          </ul>
          {!full && <Link className="shop-link" to="/field-proof">Meet the shop and the builder <ArrowRight aria-hidden /></Link>}
        </div>
        <figure>
          <blockquote>
            “We used to track PMs on paper and hope nothing slipped through. Now every machine has a QR code — scanning it proves exactly where it was dropped off and pulls up the full inspection history. I can see at a glance that every item was checked for defects, and so can my customers.”
          </blockquote>
          <figcaption>
            <img width={60} height={60} alt="" loading="lazy" src="/images/brand/logos/3A-Equipment-Logo-Medium.png" />
            <span><strong>Matt Hankins</strong>Owner, <a href="https://3aequip.com">3-A Equipment</a></span>
          </figcaption>
        </figure>
      </div>
    </section>
  );
}

const dataSteps = [
  { icon: FileSpreadsheet, title: 'Bring your list', detail: 'Save your Excel fleet sheet as CSV. Map the columns and check for errors before import.' },
  { icon: LockKeyhole, title: 'Keep control', detail: 'No ERP write access required. We don’t sell your shop records or use them to train AI models.' },
  { icon: Download, title: 'Take a copy', detail: 'Download your fleet as CSV. Export work orders, labor and materials to Excel whenever you need them.' },
];

export function DataSteps() {
  return (
    <section id="data" className="shop-block">
      <div className="shop-wrap">
        <p className="shop-eyebrow">Data &amp; security</p>
        <h2>Your shop owns the records.</h2>
        <ol className="shop-columns">
          {dataSteps.map(({ icon: Icon, title, detail }) => (
            <li key={title}>
              <Icon aria-hidden />
              <h3>{title}</h3>
              <p>{detail}</p>
            </li>
          ))}
        </ol>
        <Link className="shop-link" to="/security-and-data">See how exports and security work <ArrowRight aria-hidden /></Link>
      </div>
    </section>
  );
}

export function ShopPlan({ full = false }: { full?: boolean }) {
  return (
    <section id="pricing" className="shop-block shop-plan">
      <div className="shop-wrap shop-split">
        <div>
          <p className="shop-eyebrow">Self-serve pricing</p>
          <h2>One shop. Unlimited seats.</h2>
          <p>Month to month. Cancel anytime. No setup fee, required onboarding or credit card.</p>
          {!full && <Link className="shop-link" to="/pricing">See pricing and terms <ArrowRight aria-hidden /></Link>}
        </div>
        <div className="shop-rate">
          <p><strong>$0</strong> / month</p>
          <ul>
            {['Unlimited users and 5 GB of photo storage', 'QR tags, work orders, inspections and parts', 'Offline field work and spreadsheet exports'].map(item => (
              <li key={item}><Check aria-hidden />{item}</li>
            ))}
          </ul>
          {full && <StartFree />}
        </div>
      </div>
    </section>
  );
}
