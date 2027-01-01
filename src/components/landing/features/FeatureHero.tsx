import { ArrowDown, ArrowRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { ImageGridScreenshot, ImageScreenshot } from '@/pages/features/data/featurePageTypes';
import { VideoGuideLink } from '@/components/support/VideoGuideLink';
import { ProductPreview } from './ProductPreview';

interface FeatureHeroProps {
  title: string;
  description: string;
  ctaText: string;
  ctaLink?: string;
  videoArticle?: string;
  preview?: ImageScreenshot | ImageGridScreenshot;
}

export const FeatureHero = ({
  title, description, ctaText, ctaLink = '/auth?tab=signup', preview, videoArticle,
}: FeatureHeroProps) => {
  return (
    <section className="shop-mast">
      <div className="shop-wrap">
        <div>
          <h1 data-route-heading="true" tabIndex={-1}>{title}</h1>
          <p>{description}</p>
          <div className="shop-actions">
            <Link className="shop-button" to={ctaLink}>{ctaText}<ArrowRight size={18} aria-hidden /></Link>
            <Link className="shop-link" to="#steps">See steps<ArrowDown size={16} aria-hidden /></Link>
            {videoArticle && <VideoGuideLink article={videoArticle} className="shop-link">Watch tutorial</VideoGuideLink>}
          </div>
        </div>
        {preview && (
          <figure className="feature-screen">
            {preview.kind === 'image-grid' ? (
              <div className="feature-phones">
                {preview.images.map(image => (
                  <ProductPreview key={image.imageUrl} image={image} title={image.imageAlt} priority />
                ))}
              </div>
            ) : <ProductPreview image={preview} title={preview.title} priority />}
            <figcaption>
              <strong>{preview.title}</strong>
              <span className="mt-1 block font-normal leading-relaxed">{preview.description}</span>
            </figcaption>
          </figure>
        )}
      </div>
    </section>
  );
};
