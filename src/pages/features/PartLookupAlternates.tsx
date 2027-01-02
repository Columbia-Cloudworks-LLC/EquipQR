import { StandardFeaturePage } from '@/components/landing/features/StandardFeaturePage';
import {
  benefits,
  capabilities,
  content,
  showcases,
  steps,
} from './data/partLookupAlternatesData';

const PartLookupAlternatesFeature = () => (
  <StandardFeaturePage
    seoPath="/features/part-lookup-alternates"
    content={content}
    benefits={benefits}
    steps={steps}
    showcases={showcases}
    capabilities={capabilities}
  />
);

export default PartLookupAlternatesFeature;
