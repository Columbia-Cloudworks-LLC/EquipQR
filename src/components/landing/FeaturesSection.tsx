import { Link } from 'react-router-dom';
import { ArrowRight, ClipboardList, Settings2, Warehouse } from 'lucide-react';
import { FEATURE_SEO_BY_PATH } from '@/lib/featureSeoContent';

const groups = [
  { title: 'At the machine', icon: ClipboardList },
  { title: 'Parts and equipment', icon: Warehouse },
  { title: 'In the office', icon: Settings2 },
] as const;

export default function FeaturesSection() {
  return (
    <section id="features" className="shop-directory" aria-labelledby="features-heading">
      <div className="shop-wrap">
        <div>
          <p className="shop-eyebrow">Feature guides</p>
          <h2 id="features-heading">Explore the shop tools</h2>
        </div>
        <nav aria-label="Feature guides">
          {groups.map(({ title, icon: Icon }) => (
            <div key={title}>
              <h3><Icon aria-hidden />{title}</h3>
              {Object.values(FEATURE_SEO_BY_PATH).filter(feature => feature.group === title)
                .map(({ path, breadcrumbLabel }) => (
                  <Link key={path} to={path}>{breadcrumbLabel}<ArrowRight size={18} aria-hidden /></Link>
                ))}
            </div>
          ))}
        </nav>
      </div>
    </section>
  );
}
