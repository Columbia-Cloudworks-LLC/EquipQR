import { Link } from 'react-router-dom';
import { PageSEO } from '@/components/seo/PageSEO';
import { ShopLayout } from '@/components/landing/ShopLayout';
import { FieldProof, StartFree } from '@/components/landing/ShopSections';
import { repairShopWorkflows } from './repairShopsWorkflows';

export default function RepairShops() {
  return (
    <ShopLayout>
      <PageSEO
        title="Built for Repair Shops"
        description="Scan a machine at drop-off and pull its service record on the phone. Photos stay on the work order. Close the job and send a QuickBooks draft."
        path="/solutions/repair-shops"
      />
      <section className="shop-mast">
        <div className="shop-wrap">
          <div className="shop-eyebrow">Repair shops</div>
          <h1 data-route-heading="true" tabIndex={-1}>Find the last repair before you open the hood.</h1>
          <p>Scan the tag at drop-off to see the last service, open issues and photos on your phone.</p>
          <div className="shop-actions">
            <StartFree />
            <Link className="shop-link" to="/how-it-works#how-it-works">Try a sample repair</Link>
          </div>
        </div>
      </section>
      <section className="shop-block">
        <div className="shop-wrap">
          <h2>Track a repair from intake to billing</h2>
          <div className="shop-grid">
            {repairShopWorkflows.map(({ title, description, icon: Icon }) => (
              <div key={title}>
                <Icon className="mb-4" size={30} aria-hidden />
                <h3>{title}</h3>
                <p>{description}</p>
              </div>
            ))}
          </div>
        </div>
      </section>
      <FieldProof />
    </ShopLayout>
  );
}
