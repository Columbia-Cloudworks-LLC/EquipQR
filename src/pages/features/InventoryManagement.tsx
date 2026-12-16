import { StandardFeaturePage } from '@/components/landing/features/StandardFeaturePage';
import { MarketingPhoto } from '@/components/landing/MarketingPhoto';
import {
  benefits,
  capabilities,
  content,
  showcases,
  steps,
} from './data/inventoryManagementData';

const InventoryManagementFeature = () => (
  <StandardFeaturePage
    seoPath="/features/inventory"
    content={content}
    benefits={benefits}
    steps={steps}
    showcases={showcases}
    capabilities={capabilities}
    afterBenefits={
      <section aria-labelledby="inventory-workshop-title" className="py-16 sm:py-20">
        <div className="shop-wrap grid items-center gap-8 lg:grid-cols-2 lg:gap-12">
          <MarketingPhoto photo="workshop" />
          <div>
            <h2 id="inventory-workshop-title" className="mb-4 text-foreground">
              Check fit and stock before a repair
            </h2>
            <p className="text-lg leading-relaxed text-muted-foreground">
              Look up parts by machine, check the quantity at each location, and record
              what the technician uses on the work order.
            </p>
          </div>
        </div>
      </section>
    }
  />
);

export default InventoryManagementFeature;
