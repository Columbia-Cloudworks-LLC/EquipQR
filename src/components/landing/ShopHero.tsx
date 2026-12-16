import { ArrowRight, Check, CirclePlay, HardHat, MonitorSmartphone, ScanLine, ShieldCheck, WifiOff } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { landingImage, sampleTag, scanPhoto } from '@/lib/landingImage';
import { StartFree } from './ShopSections';

const benefits = [
  { icon: ScanLine, title: 'Scan any machine', detail: 'History in one scan', path: '/how-it-works' },
  { icon: WifiOff, title: 'Works offline', detail: 'Syncs back in range', path: '/how-it-works#offline' },
  { icon: ShieldCheck, title: 'You own your data', detail: 'CSV & Excel exports', path: '/security-and-data#export' },
  { icon: HardHat, title: 'US-based support', detail: 'Talk to the founder', path: '/field-proof#founder' },
];

export function ScannedRecord() {
  return (
    <img className="shop-record" width={780} height={1266} loading="lazy"
      src={landingImage('ex014-record.webp')}
      alt="Sample EquipQR record for EX-014, a Cat 336F at 4,812 hours. Last service at 4,750 hours. Report Issue / New WO opens a repair ticket." />
  );
}

export default function ShopHero() {
  return (
    <>
      <section className="shop-hero" aria-labelledby="shop-headline">
        <div className="shop-photo">
          <div className="shop-scene">
            <img
              {...scanPhoto} width={1536} height={1024} fetchPriority="high"
              alt="A mechanic checks the EquipQR record on a phone beside excavator EX-014’s QR tag"
            />
            <Link className="shop-tag" to="#how-it-works" aria-label="Try the EX-014 repair walkthrough">
              <img src={sampleTag(window.location.hostname)} alt="" width={148} height={148} />
            </Link>
          </div>
          <Dialog>
            <DialogTrigger className="shop-record-trigger">
              <span className="shop-preview"><MonitorSmartphone size={18} aria-hidden /> View scanned record</span>
            </DialogTrigger>
            <DialogContent className="shop-screen-dialog">
              <DialogTitle>EX-014 · Sample record</DialogTitle>
              <DialogDescription>
                The tech checks the last service before reporting a leaking hydraulic hose.
              </DialogDescription>
              <ScannedRecord />
              <Link className="shop-link" to="/how-it-works#how-it-works">Try the repair ticket <ArrowRight aria-hidden /></Link>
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
