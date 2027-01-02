import { Link } from 'react-router-dom';

interface FeatureCTAProps {
  title: string;
  description: string;
  primaryCtaText: string;
  primaryCtaLink?: string;
  secondaryCtaText?: string;
  secondaryCtaLink?: string;
  className?: string;
}

export const FeatureCTA = ({
  title,
  description,
  primaryCtaText,
  primaryCtaLink = '/auth?tab=signup',
  secondaryCtaText = 'All equipment features',
  secondaryCtaLink = '/#features',
  className = '',
}: FeatureCTAProps) => {
  return (
    <section className={'shop-close ' + className}>
      <div className="shop-wrap">
        <div>
          <h2>{title}</h2>
          <p>{description}</p>
          <div className="shop-actions">
            <Link className="shop-link" to={secondaryCtaLink}>{secondaryCtaText}</Link>
            <Link className="shop-link" to="/pricing">See pricing</Link>
          </div>
        </div>
        <Link className="shop-button" to={primaryCtaLink}>{primaryCtaText}</Link>
      </div>
    </section>
  );
};
