import { usePublicScroll } from '@/routes/usePublicScroll';
import ShopHero from '@/components/landing/ShopHero';
import FeaturesSection from '@/components/landing/FeaturesSection';
import { ShopLayout } from '@/components/landing/ShopLayout';
import { ShopWorkflow, ShopComparison } from '@/components/landing/ShopWorkflow';
import { FieldProof, DataSteps, ShopPlan } from '@/components/landing/ShopSections';

export default function Landing() {
  usePublicScroll();
  return (
    <ShopLayout>
      <ShopHero />
      <ShopWorkflow />
      <FeaturesSection />
      <ShopComparison />
      <FieldProof />
      <DataSteps />
      <ShopPlan />
    </ShopLayout>
  );
}
