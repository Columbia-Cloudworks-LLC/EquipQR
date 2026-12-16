import { StandardFeaturePage } from '@/components/landing/features/StandardFeaturePage';
import { benefits, content, showcases, steps } from './data/customerCrmData';

const CustomerCRMFeature = () => (
  <StandardFeaturePage
    seoPath="/features/customer-crm"
    content={content}
    benefits={benefits}
    steps={steps}
    showcases={showcases}
  />
);

export default CustomerCRMFeature;
