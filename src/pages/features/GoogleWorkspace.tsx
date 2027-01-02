import { StandardFeaturePage } from '@/components/landing/features/StandardFeaturePage';
import { benefits, content, showcases, steps } from './data/googleWorkspaceData';

const GoogleWorkspaceFeature = () => (
  <StandardFeaturePage
    seoPath="/features/google-workspace"
    content={content}
    benefits={benefits}
    steps={steps}
    showcases={showcases}
  />
);

export default GoogleWorkspaceFeature;
