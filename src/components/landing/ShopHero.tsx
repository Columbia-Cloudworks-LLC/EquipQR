import { CirclePlay, Download, Mail, MonitorSmartphone, ScanLine, WifiOff } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { landingImage, sampleTag, scanPhoto } from '@/lib/landingImage';
import { StartFree } from './ShopSections';

const shopLinks = [
  { title: 'Scan a machine', icon: ScanLine, path: '/how-it-works#how-it-works' },
  { title: 'Work offline', icon: WifiOff, path: '/how-it-works#offline' },
  { title: 'Export shop records', icon: Download, path: '/security-and-data#export' },
  { title: 'Talk to the founder', icon: Mail, path: '/field-proof#founder' },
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
              <DialogTitle>Sample record for EX-014</DialogTitle>
              <DialogDescription>
                The tech checks the last service before reporting a leaking hydraulic hose.
              </DialogDescription>
              <ScannedRecord />
              <Link className="shop-link" to="/how-it-works#how-it-works">Try the repair ticket</Link>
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
              Service your own fleet, customer equipment, or both. Scan an EquipQR tag to see service history and log repairs on your phone.
            </p>
            <div className="shop-actions">
              <StartFree />
              <Link className="shop-button shop-outline" to="#sample-ticket">
                <CirclePlay size={20} aria-hidden /> Try a sample repair
              </Link>
            </div>
            <p className="shop-terms">$0 per month. No credit card required.</p>
          </div>
        </div>
      </section>
      <nav className="shop-strip" aria-label="Shop resources">
        <div className="shop-wrap">
          {shopLinks.map(({ title, path, icon: Icon }) => (
            <Link key={path} to={path}><Icon size={19} aria-hidden />{title}</Link>
          ))}
        </div>
      </nav>
    </>
  );
}
