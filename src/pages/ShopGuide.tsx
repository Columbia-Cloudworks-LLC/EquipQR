import { Link } from 'react-router-dom';
import { ArrowDown, ArrowRight, Plus } from 'lucide-react';
import { PageSEO } from '@/components/seo/PageSEO';
import { JsonLd } from '@/components/seo/JsonLd';
import { buildFaqPageSchema } from '@/lib/structuredData';
import type { ShopPage } from '@/lib/shopPages';
import { ShopLayout } from '@/components/landing/ShopLayout';
import { ScannedRecord } from '@/components/landing/ShopHero';
import { FieldProof, ShopPlan, founderEmail } from '@/components/landing/ShopSections';
import { ShopWorkflow } from '@/components/landing/ShopWorkflow';
import { questions } from '@/components/landing/shopQuestions';

const workflow = [
  ['Load your fleet', 'Add one machine or ask an owner or admin to import your fleet. In Data & privacy, choose Equipment under Import CSV, then Import equipment. Match the columns and check the preview.'],
  ['Tag the machine', 'Print the EquipQR code on a durable label. Keep your existing asset ID as the machine’s unit number. Stick it where a tech can reach it. Give separately tracked attachments their own tags.'],
  ['Scan in the yard', 'Point a phone camera at the tag. Sign in to open that machine’s record and look up the last service before starting another job.'],
  ['Write up the job', 'Open a work order, log labor and parts, add photos and run the inspection checklist. Use meter readings and PM schedules to plan the next service.'],
  ['Review the bill', 'Check completed work and export the summary to Excel. If you choose to connect QuickBooks Online, send the job over as an unsent invoice and review it there.'],
];

const paperwork = [
  {
    title: 'Keep the repair ticket on your phone',
    copy: 'Record labor, parts, photos, inspections and signed estimates digitally. Review completed jobs in the office. For final invoices, use your accounting system or send a draft to QuickBooks Online.',
  },
  {
    title: 'Print the tag once',
    copy: 'Attach an EquipQR label to each machine. Keep existing asset tags in place and enter their IDs as unit numbers. If a sticker wears out, search by unit or serial number.',
  },
  {
    title: 'Check which originals you need',
    copy: 'Confirm what your customer, warranty provider or inspection program accepts before discarding forms. Keep required originals. Save photos separately from the shop export.',
    link: { to: '/security-and-data#export', label: 'How to keep your records' },
  },
  {
    title: 'Plan for a job without signal',
    copy: 'Open the job and check your offline copy before leaving. If a machine is missing, write down the unit, hours and parts. When you reconnect, check for an existing ticket before entering the work.',
    link: { to: '#offline', label: 'Working offline' },
  },
];

function HowItWorks() {
  return (
    <>
      <section className="shop-block">
        <div className="shop-wrap shop-split">
          <div>
            <h2>One record follows the machine.</h2>
            <p>Excavator EX-014 comes back with a leaking hydraulic hose. The mechanic needs the last repair and the office needs every billable part.</p>
          </div>
          <ol className="shop-steps">
            {workflow.map(([title, copy], index) => (
              <li key={title}><span>{index + 1}</span><div><h3>{title}</h3><p>{copy}</p></div></li>
            ))}
          </ol>
        </div>
      </section>
      <ShopWorkflow full />
      <section className="shop-block" id="paperwork" aria-labelledby="paperwork-heading">
        <div className="shop-wrap">
          <h2 id="paperwork-heading">What paperwork can EquipQR replace?</h2>
          <div className="shop-grid">
            {paperwork.map(({ title, copy, link }) => (
              <div key={title}>
                <h3>{title}</h3>
                <p>{copy}</p>
                {link && <Link className="shop-link" to={link.to}>{link.label}</Link>}
              </div>
            ))}
          </div>
        </div>
      </section>
      <section className="shop-block shop-dark" id="offline">
        <div className="shop-wrap shop-split">
          <div>
            <h2>When the metal roof kills reception.</h2>
          </div>
          <div className="shop-copy">
            <p>Sign in while online and check when EquipQR last saved your records. The same browser can use saved machines, jobs and checklists for up to 14 days. A browser cleanup or app update can remove that copy sooner.</p>
            <p>Record work on a saved job. Keep the app open when you reconnect and check for pending or failed changes before you clear browser data or switch devices.</p>
            <p>A first-time lookup needs a connection. Offline, the parts picker shows saved stock without checking which parts fit. Check the part number before you order.</p>
          </div>
        </div>
      </section>
      <section className="shop-block">
        <div className="shop-wrap shop-split">
          <div className="shop-copy">
            <h2>Who handles the repair on EX-014?</h2>
            <h3>Field and shop techs</h3>
            <p>Scan EX-014 and check the last service at 4,750 hours. Choose Report Issue / New WO to start the repair. Add the replacement hose and labor to the ticket.</p>
            <h3>Service managers and owners</h3>
            <p>Review the hose and labor on WO-1042 before billing the customer. Owners and admins can also check the audit log for changes.</p>
          </div>
          <ScannedRecord />
        </div>
      </section>
    </>
  );
}

function SecurityAndData() {
  return (
    <>
      <section className="shop-block" id="privacy">
        <div className="shop-wrap shop-split">
          <h2>How we protect shop data</h2>
          <div className="shop-copy">
            <p>Your equipment list, work orders, photos, customer names and pricing belong to you. We never sell them to dealers, brokers, manufacturers or anyone else.</p>
            <p>We don’t use those records to train public or proprietary AI models or give them to another company for training.</p>
            <p>We use service providers to run EquipQR. The <Link to="/privacy-policy">privacy policy</Link> explains what they process and when disclosure is required by law.</p>
          </div>
        </div>
      </section>
      <section className="shop-block shop-dark">
        <div className="shop-wrap">
          <h2>Who can see a repair photo?</h2>
          <div className="shop-grid">
            <div><h3>Separate shop records</h3><p>Database rules called Row Level Security check organization membership and permissions. Scanning a sticker doesn’t grant access to another shop’s work orders.</p></div>
            <div><h3>Private file storage</h3><p>Work order photos live in private storage. After checking access, the app requests a signed link that expires. Treat that link as private until it expires.</p></div>
            <div><h3>Protecting your records</h3><p>EquipQR uses HTTPS for connections to the app. Export shop records regularly and keep separate copies of important photos. Changes waiting on a phone are only on that device.</p></div>
            <div><h3>A record of changes</h3><p>Owners and admins can see who changed a work order and when. Audit events are append-only. Editing the ticket doesn’t overwrite that history.</p></div>
          </div>
        </div>
      </section>
      <section className="shop-block" id="export">
        <div className="shop-wrap shop-split">
          <div>
            <h2>Export your records before cancellation</h2>
            <p>Finish syncing each phone before downloading. The Equipment list can omit archived machines and large fleets can exceed its row limit. Use the owner export for your shop records.</p>
          </div>
          <div className="shop-copy">
            <h3>1. Download the shop records</h3>
            <p>As an owner, open Data &amp; privacy in your shop settings. Under Shop data, choose a CSV ZIP archive or a single JSON file, then Export shop data. Check the record counts in the manifest against your fleet, including released machines. Keep the download private.</p>
            <h3>2. Save the service history</h3>
            <p>The archive excludes uploads, private notes, scan logs and credentials. Save the files you need separately. For an Excel report, select the teams, statuses and dates in Reports. Export the Audit Log separately.</p>
            <h3>3. Check your files before leaving</h3>
            <p>The free plan has no renewal charge. If you have a subscription, cancel before renewal. Access ends at the end of the term. The <Link to="/terms-of-service">terms</Link> allow 30 days after termination to export, except for unlawful activity or significant security risk.</p>
          </div>
        </div>
      </section>
    </>
  );
}

function Pricing() {
  return (
    <>
      <ShopPlan full />
      <section id="terms" className="shop-block">
        <div className="shop-wrap shop-split">
          <div className="shop-copy">
            <h2>What makes the bill change?</h2>
            <p>Ten seats cost the same as two. The self-serve plan is $0 per month with 5 GB of photo storage for the shop. There’s no per-machine charge or multi-year commitment.</p>
            <p>For paid subscriptions, the <Link to="/terms-of-service">terms</Link> require 30 days’ notice before a price change. The new price applies at the next renewal. Cancel before then to avoid the new rate.</p>
          </div>
          <div className="shop-copy">
            <h2>Need a hand with the spreadsheet?</h2>
            <p>The CSV importer and setup tools are included. If you’d like help cleaning up a messy asset list or loading your yard, ask Nicholas about optional onboarding before you send any records.</p>
            <a className="shop-link" href={'mailto:' + founderEmail + '?subject=Fleet%20onboarding'}>Ask about onboarding</a>
          </div>
        </div>
      </section>
    </>
  );
}

function FieldGuide() {
  return (
    <>
      <FieldProof full />
      <section className="shop-block" id="founder">
        <div className="shop-wrap shop-split">
          <div className="shop-copy">
            <h2>Support from founder Nicholas King</h2>
            <p>Nicholas is the US systems engineer behind Columbia Cloudworks LLC. He has spent more than 15 years managing critical enterprise systems. He built EquipQR alongside working Texas shops, starting with 3-A Equipment in Giddings.</p>
            <p>Have a question about a job that won’t sync or a tag that won’t scan? Write directly to the person responsible for the system.</p>
            <a className="shop-link" href={'mailto:' + founderEmail}>{founderEmail}</a>
          </div>
          <div className="shop-copy">
            <h2>What’s been fixed?</h2>
            <p>Version 3.42.0 added offline parts entry. After reconnecting, check the part on the ticket and the quantity in inventory. If either looks wrong, contact support before entering it again.</p>
            <p>Read the public log for dated repairs, security changes and improvements for field crews. You can also keep <Link to="/security-and-data#export">your own copies of shop records</Link>.</p>
            <Link className="shop-link" to="/releases">Read the live changelog</Link>
          </div>
        </div>
      </section>
    </>
  );
}

function Questions() {
  return (
    <section id="questions" className="shop-block">
      <JsonLd id="shop-faq" data={buildFaqPageSchema(questions)} />
      <div className="shop-wrap shop-faq">
        {questions.map(({ question, answer }) => (
          <details key={question}>
            <summary>{question}<Plus aria-hidden /></summary>
            <p>{answer}</p>
          </details>
        ))}
        <div className="shop-actions">
          <Link className="shop-link" to="/security-and-data#export">Export instructions</Link>
          <a className="shop-link" href={'mailto:' + founderEmail}>Ask Nicholas directly</a>
        </div>
      </div>
    </section>
  );
}

const guideLinks: Record<ShopPage['path'], [string, string][]> = {
  '/how-it-works': [['Try the sample ticket', '#how-it-works'], ['Working offline', '#offline']],
  '/pricing': [['What’s included', '#pricing'], ['Pricing terms', '#terms']],
  '/security-and-data': [['Export instructions', '#export'], ['Privacy controls', '#privacy']],
  '/field-proof': [['Read the shop’s story', '#customers'], ['Meet the founder', '#founder']],
  '/faq': [['Browse questions', '#questions'], ['Contact support', '/support']],
};

const guides = {
  '/how-it-works': HowItWorks,
  '/security-and-data': SecurityAndData,
  '/pricing': Pricing,
  '/field-proof': FieldGuide,
  '/faq': Questions,
};

export default function ShopGuide({ page }: { page: ShopPage }) {
  const Content = guides[page.path];
  return (
    <ShopLayout>
      <PageSEO title={page.title} description={page.description} path={page.path} />
      <section className="shop-mast" data-guide={page.path}>
        <div className="shop-wrap">
          <div className="shop-eyebrow">{page.navLabel}</div>
          <h1 data-route-heading="true" tabIndex={-1}>{page.heading}</h1>
          <nav className="guide-links" aria-label="Guide shortcuts">
            {guideLinks[page.path].map(([label, path]) => (
              <Link to={path} key={path}>
                {path.startsWith('#') ? <ArrowDown aria-hidden /> : <ArrowRight aria-hidden />}
                {label}
              </Link>
            ))}
          </nav>
        </div>
      </section>
      <Content />
    </ShopLayout>
  );
}
