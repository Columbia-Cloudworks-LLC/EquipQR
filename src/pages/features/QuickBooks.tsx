import { StandardFeaturePage } from '@/components/landing/features/StandardFeaturePage';
import { benefits, content, showcases, steps } from './data/quickBooksData';

const QuickBooksFeature = () => (
  <StandardFeaturePage
    seoPath="/features/quickbooks"
    content={content}
    benefits={benefits}
    steps={steps}
    showcases={showcases}
  />
);

export default QuickBooksFeature;
