import type { ReactNode } from 'react';
import { PageSEO } from '@/components/seo/PageSEO';
import { FeaturePageLayout } from '@/components/landing/features/FeaturePageLayout';
import { FeatureHero } from '@/components/landing/features/FeatureHero';
import { FeatureSection } from '@/components/landing/features/FeatureSection';
import { BenefitCard } from '@/components/landing/features/BenefitCard';
import { StepList } from '@/components/landing/features/StepList';
import { FeatureShowcaseList } from '@/components/landing/features/FeatureShowcaseList';
import { FeatureCTA } from '@/components/landing/features/FeatureCTA';
import { CapabilitiesGrid } from '@/components/landing/features/CapabilitiesGrid';
import { getFeatureSeoByPath } from '@/lib/featureSeoContent';
import type {
  Benefit,
  Capability,
  FeaturePageContent,
  ShowcaseItem,
  Step,
} from '@/pages/features/data/featurePageTypes';

const DEFAULT_PRIMARY_CTA = 'Create Free Account';

export interface StandardFeaturePageProps {
  seoPath: string;
  content: FeaturePageContent;
  benefits: Benefit[];
  steps: Step[];
  showcases: ShowcaseItem[];
  capabilities?: Capability[];
  afterBenefits?: ReactNode;
  afterSteps?: ReactNode;
}

export const StandardFeaturePage = ({
  seoPath,
  content,
  benefits,
  steps,
  showcases,
  capabilities,
  afterBenefits,
  afterSteps,
}: StandardFeaturePageProps) => {
  const seo = getFeatureSeoByPath(seoPath);
  if (!seo) {
    throw new Error(`Missing feature SEO config for path: ${seoPath}`);
  }

  const preview = showcases.find(item => item.kind === 'image' || item.kind === 'image-grid');
  const remaining = showcases.filter(item => item !== preview);
  const examples = (
    <FeatureSection
      title={content.showcaseTitle}
      description={content.showcaseDescription}
      className={content.showcaseClassName}
    >
      <FeatureShowcaseList items={remaining} />
    </FeatureSection>
  );

  return (
    <>
      <PageSEO title={seo.pageTitle} description={seo.description} path={seo.path} />
      <FeaturePageLayout howToSteps={steps}>
        <FeatureHero
          title={seo.heroTitle}
          description={seo.heroDescription}
          ctaText={DEFAULT_PRIMARY_CTA}
          preview={preview}
        />

        <FeatureSection
          title={content.benefitsTitle}
          description={content.benefitsDescription}
          split
        >
          <ul aria-label={content.benefitsTitle} className="divide-y border-y">
            {benefits.map((benefit) => (
              <BenefitCard key={benefit.title} {...benefit} />
            ))}
          </ul>
        </FeatureSection>

        {afterBenefits}

        {capabilities && capabilities.length > 0 && (
          <FeatureSection
            title={content.capabilitiesTitle!}
            description={content.capabilitiesDescription!}
          >
            <CapabilitiesGrid capabilities={capabilities} />
          </FeatureSection>
        )}

        <FeatureSection
          title={content.stepsTitle}
          description={content.stepsDescription}
          className={content.stepsClassName}
          split
        >
          <StepList steps={steps} />
        </FeatureSection>

        {afterSteps}

        {remaining.length > 0 && examples}

        <FeatureCTA
          title={content.ctaTitle}
          description={content.ctaDescription}
          primaryCtaText={DEFAULT_PRIMARY_CTA}
          className={content.ctaClassName}
        />
      </FeaturePageLayout>
    </>
  );
};
