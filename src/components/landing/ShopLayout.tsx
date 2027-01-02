import type { ReactNode } from 'react';
import LandingHeader from './LandingHeader';
import LandingFooter from './LandingFooter';
import { ShopClose } from './ShopSections';

export function ShopLayout({ children }: { children: ReactNode }) {
  return (
    <div className="shop">
      <LandingHeader />
      <main id="main-content" tabIndex={-1}>
        {children}
        <ShopClose />
      </main>
      <LandingFooter />
    </div>
  );
}
