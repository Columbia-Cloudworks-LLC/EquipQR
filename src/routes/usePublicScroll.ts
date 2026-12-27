import { useLayoutEffect } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';
import { usePrefersReducedMotion } from '@/hooks/use-prefers-reduced-motion';

// Suspense can collapse the old document before the browser restores its scroll.
const positions = new Map<string, number>();

export function usePublicScroll() {
  const { hash, pathname, key } = useLocation();
  const navigation = useNavigationType();
  const reducedMotion = usePrefersReducedMotion();
  useLayoutEffect(() => {
    const saved = positions.get(key);
    if (hash && pathname === '/releases') return; // Release history opens its own entries.
    // Explicit fragments take precedence over a previously saved position.
    if (hash) {
      try {
        const target = document.getElementById(decodeURIComponent(hash.slice(1)));
        if (target) {
          if (!target.hasAttribute('tabindex') && target.tabIndex < 0) target.tabIndex = -1;
          target.focus({ preventScroll: true });
          target.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth' });
        }
      } catch {
        // Ignore malformed percent escapes in a pasted fragment.
      }
    } else {
      document.documentElement.scrollTop = navigation === 'POP' ? saved ?? 0 : 0;
    }

    const remember = () => {
      positions.set(key, window.scrollY);
    };
    remember();
    if (positions.size > 40) positions.delete(positions.keys().next().value ?? '');
    window.addEventListener('scroll', remember, { passive: true });
    return () => window.removeEventListener('scroll', remember);
  }, [hash, pathname, key, reducedMotion, navigation]);
}
