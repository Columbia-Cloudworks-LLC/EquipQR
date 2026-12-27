import type { ReactNode } from 'react';
import LandingHeader from '@/components/landing/LandingHeader';
import LegalFooter from '@/components/layout/LegalFooter';

export function PublicDocument({ children }: { children: ReactNode }) {
  return (
    <div className="shop-document flex min-h-screen flex-col bg-background">
      <LandingHeader />
      <main id="main-content" tabIndex={-1} className="flex-1">{children}</main>
      <LegalFooter contextAware={false} />
    </div>
  );
}
