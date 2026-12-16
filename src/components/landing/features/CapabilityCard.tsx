import type { Capability } from '@/pages/features/data/featurePageTypes';

export const CapabilityCard = ({ icon: Icon, name, description }: Capability) => (
  <div className="grid gap-2 py-4 md:grid-cols-[2fr_3fr] md:gap-8">
    <dt className="flex items-center gap-3 font-semibold">
      <Icon className="h-5 w-5 shrink-0 text-primary" aria-hidden />
      {name}
    </dt>
    <dd className="text-muted-foreground">{description}</dd>
  </div>
);
