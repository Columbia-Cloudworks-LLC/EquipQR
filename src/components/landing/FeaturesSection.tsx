import { Link } from 'react-router-dom';
import { ArrowUpRight } from 'lucide-react';
import { FEATURE_SEO_BY_PATH } from '@/lib/featureSeoContent';

export default function FeaturesSection() {
  return (
    <section id="features" className="shop-directory" aria-labelledby="features-heading">
      <div className="shop-wrap">
        <div>
          <p className="shop-eyebrow">Feature guides</p>
          <h2 id="features-heading">Explore the shop tools</h2>
        </div>
        <nav aria-label="Feature guides">
          {Object.values(FEATURE_SEO_BY_PATH).map(({ path, breadcrumbLabel }) => (
            <Link key={path} to={path}>{breadcrumbLabel}<ArrowUpRight size={18} aria-hidden /></Link>
          ))}
        </nav>
      </div>
    </section>
  );
}
