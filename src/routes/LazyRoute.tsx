import { Suspense, type ReactNode } from 'react';
import { textRouteFallback } from '@/routes/routerConfig';
import { usePublicScroll } from './usePublicScroll';

function ScrollOnLoad() {
  usePublicScroll();
  return null;
}

export const LazyRoute = ({ children }: { children: ReactNode }) => (
  <Suspense fallback={textRouteFallback}><ScrollOnLoad />{children}</Suspense>
);
