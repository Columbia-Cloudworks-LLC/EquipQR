import { StandardFeaturePage } from '@/components/landing/features/StandardFeaturePage';
import { benefits, content, showcases, steps } from './data/workOrderManagementData';

const WorkOrderManagementFeature = () => (
  <StandardFeaturePage
    seoPath="/features/work-order-management"
    content={content}
    benefits={benefits}
    steps={steps}
    showcases={showcases}
  />
);

export default WorkOrderManagementFeature;
