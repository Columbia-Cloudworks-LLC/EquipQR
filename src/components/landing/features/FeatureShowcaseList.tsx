import type { ReactNode } from 'react';
import { DemoVideo } from '@/components/landing/features/DemoVideo';
import { ScreenshotBlock } from '@/components/landing/features/ScreenshotBlock';
import { landingVideo } from '@/lib/landingVideo';
import type { ShowcaseItem } from '@/pages/features/data/featurePageTypes';

interface FeatureShowcaseListProps {
  items: ShowcaseItem[];
}

function renderShowcaseItem(item: ShowcaseItem): ReactNode {
  switch (item.kind) {
    case 'image':
      return (
        <ScreenshotBlock
          key={item.title}
          imageUrl={item.imageUrl}
          imageAlt={item.imageAlt}
          title={item.title}
          description={item.description}
        />
      );
    case 'demo-video':
      return (
        <figure key={item.title} className="grid items-center gap-6 md:grid-cols-2">
          <DemoVideo baseName={item.baseName} buildUrl={landingVideo} alt={item.alt} />
          <figcaption className="max-w-prose">
            <h3 className="mb-2 text-lg font-semibold">{item.title}</h3>
            <p className="text-muted-foreground">{item.description}</p>
          </figcaption>
        </figure>
      );
    case 'image-grid':
      return (
        <figure key={item.title}>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-4">
            {item.images.map((image) => (
              <img key={image.imageAlt} src={image.imageUrl} alt={image.imageAlt} className="w-full h-auto" loading="lazy" />
            ))}
          </div>
          <figcaption>
            <h3 className="mb-2 text-lg font-semibold">{item.title}</h3>
            <p className="text-muted-foreground">{item.description}</p>
          </figcaption>
        </figure>
      );
    default:
      return null;
  }
}

export const FeatureShowcaseList = ({ items }: FeatureShowcaseListProps) => (
  <div className="min-w-0 space-y-12">{items.map(renderShowcaseItem)}</div>
);
