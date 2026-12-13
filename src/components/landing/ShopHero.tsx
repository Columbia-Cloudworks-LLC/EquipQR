import { ArrowRight, Check, CirclePlay, HardHat, MonitorSmartphone, ScanLine, ShieldCheck, WifiOff } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { landingImage, scanPhoto } from '@/lib/landingImage';
import { StartFree } from './ShopSections';

const benefits = [
  { icon: ScanLine, title: 'Scan any machine', detail: 'History in one scan', path: '/how-it-works' },
  { icon: WifiOff, title: 'Works offline', detail: 'Syncs back in range', path: '/how-it-works#offline' },
  { icon: ShieldCheck, title: 'You own your data', detail: 'CSV & Excel exports', path: '/security-and-data#export' },
  { icon: HardHat, title: 'US-based support', detail: 'Talk to the founder', path: '/field-proof#founder' },
];

export function WorkOrderScreens() {
  return (
    <div className="shop-screens">
      <img width={1600} height={1010} loading="lazy" src={landingImage('work-order-detail-2026-04.webp')}
        alt="Office view of the completed Bobcat E165 work order, with serial BOE1-454656 and 250 hours" />
      <img width={676} height={1857} loading="lazy" src={landingImage('mobile-work-order-detail-2026-04.webp')}
        alt="Mechanic’s phone showing the same Bobcat E165 and completed inspection checklist" />
    </div>
  );
}

export default function ShopHero() {
  return (
    <>
      <section className="shop-hero" aria-labelledby="shop-headline">
        <div className="shop-photo">
          <img
            {...scanPhoto} width={1536} height={1024} fetchPriority="high"
            alt="A mechanic scans the QR plate on excavator EX-014 with a phone"
          />
          <Dialog>
            <DialogTrigger className="shop-preview">
              <MonitorSmartphone size={18} aria-hidden /> View app screens
            </DialogTrigger>
            <DialogContent size="full" className="shop-screen-dialog">
              <DialogTitle>One work order, two views</DialogTitle>
              <DialogDescription>
                The tech finishes the 250-hour inspection on a phone. The office sees the completed work order on the same Bobcat E165.
              </DialogDescription>
              <WorkOrderScreens />
              <Link className="shop-link" to="/how-it-works">Follow a repair <ArrowRight aria-hidden /></Link>
            </DialogContent>
          </Dialog>
        </div>
        <div className="shop-wrap">
          <div className="shop-hero-copy">
            <p className="shop-eyebrow">For heavy equipment shops</p>
            <h1 id="shop-headline" data-route-heading="true" tabIndex={-1}>
              Ditch the paper <span>work orders.</span>
            </h1>
            <p className="shop-lead">
              Scan a QR tag to pull up a machine’s history. Log work orders, parts and preventive maintenance from your phone. No IT overhaul.
            </p>
            <div className="shop-actions">
              <StartFree />
              <Link className="shop-button shop-outline" to="#how-it-works">
                <CirclePlay size={20} aria-hidden /> See how it works
              </Link>
            </div>
            <ul className="shop-checks">
              {['$0 per month', 'No credit card', 'No lock-in'].map(term => (
                <li key={term}><Check size={16} strokeWidth={3} aria-hidden />{term}</li>
              ))}
            </ul>
          </div>
        </div>
      </section>
      <div className="shop-strip">
        <div className="shop-wrap">
          {benefits.map(({ icon: Icon, title, detail, path }) => (
            <Link key={title} to={path}>
              <Icon aria-hidden strokeWidth={1.7} />
              <span><strong>{title}</strong>{detail}</span>
            </Link>
          ))}
        </div>
      </div>
    </>
  );
}
