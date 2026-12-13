import { Link, useLocation } from 'react-router-dom';
import { ArrowRight, Plus } from 'lucide-react';
import { FEATURE_SEO_BY_PATH } from '@/lib/featureSeoContent';

export default function FeaturesSection() {
  const { hash } = useLocation();
  return (
    <details id="features" className="shop-wrap shop-directory" open={hash === '#features'}>
      <summary>Browse all features <Plus aria-hidden /></summary>
      <nav aria-label="Feature guides">
        {Object.values(FEATURE_SEO_BY_PATH).map(({ path, breadcrumbLabel }) => (
          <Link key={path} to={path}>{breadcrumbLabel} <ArrowRight size={16} aria-hidden /></Link>
        ))}
      </nav>
    </details>
  );
}
