import { useEffect, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { usePrefersReducedMotion } from '@/hooks/use-prefers-reduced-motion';
import LandingHeader from './LandingHeader';
import LandingFooter from './LandingFooter';
import { ShopClose } from './ShopSections';

export function ShopLayout({ children }: { children: ReactNode }) {
  const { hash, pathname } = useLocation();
  const reducedMotion = usePrefersReducedMotion();

  useEffect(() => {
    if (!hash) {
      document.documentElement.scrollTop = 0;
      return;
    }
    let id: string;
    try {
      id = decodeURIComponent(hash.slice(1));
    } catch {
      return;
    }
    document.getElementById(id)?.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth' });
  }, [hash, pathname, reducedMotion]);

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
