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
          <p className="shop-eyebrow">Heavy equipment repair shops</p>
          <h1 data-route-heading="true" tabIndex={-1}>Find the last repair before you open the hood.</h1>
          <p>A loader hits the lot. Scan the sticker to see its last service, open issues and photos on your phone.</p>
          <div className="shop-actions"><StartFree /></div>
        </div>
      </section>
      <section className="shop-block">
        <div className="shop-wrap">
          <p className="shop-eyebrow">From the counter to the bay</p>
          <h2>Keep the job together.</h2>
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
