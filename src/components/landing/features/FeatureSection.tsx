import { ReactNode } from 'react';

interface FeatureSectionProps {
  title: string;
  description: string;
  children: ReactNode;
  className?: string;
  split?: boolean;
}

export const FeatureSection = ({ title, description, children, className = '', split = false }: FeatureSectionProps) => {
  return (
    <section className={`py-12 lg:py-20 ${className}`}>
      <div className={`shop-wrap grid gap-8 ${split ? 'lg:grid-cols-[2fr_3fr] lg:gap-16' : ''}`}>
        <header>
          <h2 className="mb-4 max-w-[22ch] text-foreground">{title}</h2>
          <p className="max-w-[58ch] text-lg leading-relaxed text-muted-foreground">{description}</p>
        </header>
        {children}
      </div>
    </section>
  );
};
