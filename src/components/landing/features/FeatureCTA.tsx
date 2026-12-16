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
          <Link className="shop-link" to={secondaryCtaLink}>{secondaryCtaText}</Link>
        </div>
        <Link className="shop-button" to={primaryCtaLink}>{primaryCtaText}</Link>
      </div>
    </section>
  );
};
