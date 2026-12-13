import { Link } from 'react-router-dom';
import { ArrowRight, type LucideIcon } from 'lucide-react';

interface FeatureHeroProps {
  icon: LucideIcon;
  title: string;
  description: string;
  ctaText: string;
  ctaLink?: string;
}

export const FeatureHero = ({ icon: Icon, title, description, ctaText, ctaLink = '/auth?tab=signup' }: FeatureHeroProps) => (
  <section className="shop-mast">
    <div className="shop-wrap">
      <p className="shop-eyebrow"><Icon aria-hidden size={20} /> Heavy equipment shops</p>
      <h1 data-route-heading="true" tabIndex={-1}>{title}</h1>
      <p>{description}</p>
      <div className="shop-actions">
        <Link className="shop-button" to={ctaLink}>{ctaText} <ArrowRight size={18} aria-hidden /></Link>
        <Link className="shop-button shop-outline" to="/pricing">See pricing</Link>
      </div>
    </div>
  </section>
);
