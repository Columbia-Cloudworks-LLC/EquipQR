import { useEffect, useRef, type FC } from 'react';
import { useLocation } from 'react-router-dom';

/**
 * Announces SPA navigations to assistive tech and moves focus to the primary route heading.
 * Only runs on pathname changes — query-string updates (filters/sorts in the dashboard) and
 * hash-only jumps must not steal focus or spam the live region.
 * Skips announcements for hash-only navigations on `/` (same-page section jumps).
 */
export const RouteAnnouncer: FC = () => {
  const { pathname, hash } = useLocation();
  const previousPath = useRef(pathname);
  const regionRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (previousPath.current === pathname) return;
    previousPath.current = pathname;

    const region = regionRef.current;
    if (!region) return;
    region.textContent = '';
    let frame: number;

    // The lazy route owns the new title and the section receiving focus.
    const announce = () => {
      const title = document.title.replace(/ \| EquipQR$/, '').trim();
      region.textContent = `Navigated to ${title || pathname}`;
      if (hash) return;
      const heading = document.querySelector<HTMLElement>('[data-route-heading="true"]');
      const main = document.getElementById('main-content');
      const target = heading ?? main?.querySelector('h1');
      if (target && !target.hasAttribute('tabindex')) target.tabIndex = -1;
      (target ?? main)?.focus({ preventScroll: true });
    };

    const pending = document.querySelector('[data-route-loading]');
    if (!pending) {
      frame = requestAnimationFrame(announce);
      return () => cancelAnimationFrame(frame);
    }
    const observer = new MutationObserver(() => {
      if (document.querySelector('[data-route-loading]')) return;
      observer.disconnect();
      frame = requestAnimationFrame(announce);
    });
    observer.observe(document.body, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [pathname, hash]);

  return (
    <div
      ref={regionRef}
      role="status"
      aria-live="polite"
      aria-atomic="true"
      className="sr-only"
    />
  );
};
