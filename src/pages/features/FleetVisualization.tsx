import { StandardFeaturePage } from '@/components/landing/features/StandardFeaturePage';
import { benefits, content, showcases, steps } from './data/fleetVisualizationData';

const FleetVisualizationFeature = () => (
  <StandardFeaturePage
    seoPath="/features/fleet-visualization"
    content={content}
    benefits={benefits}
    steps={steps}
    showcases={showcases}
  />
);

export default FleetVisualizationFeature;
