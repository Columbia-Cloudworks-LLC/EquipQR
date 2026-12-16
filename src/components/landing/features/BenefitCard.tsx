import type { Benefit } from '@/pages/features/data/featurePageTypes';

export const BenefitCard = ({ icon: Icon, title, description }: Benefit) => (
  <li className="flex gap-4 py-6">
    <Icon className="mt-1 h-5 w-5 shrink-0 text-primary" aria-hidden />
    <div>
      <h3 className="text-xl font-semibold">{title}</h3>
      <p className="mt-1 leading-relaxed text-muted-foreground">{description}</p>
    </div>
  </li>
);
