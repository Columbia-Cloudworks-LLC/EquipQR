import { Link } from 'react-router-dom';

interface FeatureHeroProps {
  title: string;
  description: string;
  ctaText: string;
  ctaLink?: string;
}

export const FeatureHero = ({ title, description, ctaText, ctaLink = '/auth?tab=signup' }: FeatureHeroProps) => (
  <section className="shop-mast">
    <div className="shop-wrap">
      <h1 data-route-heading="true" tabIndex={-1}>{title}</h1>
      <p>{description}</p>
      <div className="shop-actions">
        <Link className="shop-button" to={ctaLink}>{ctaText}</Link>
        <Link className="shop-link" to="/pricing">See pricing</Link>
      </div>
    </div>
  </section>
);
