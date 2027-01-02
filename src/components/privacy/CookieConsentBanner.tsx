import { DEVICE_NAVIGATION_ENABLED } from '@/lib/flags';
import { useLayoutEffect, useRef } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { useCookieConsent } from '@/contexts/CookieConsentContext';
import { describeTelemetryProviders } from '@/lib/telemetryConsent';

/**
 * Global first-visit cookies / browser-storage notice with Accept and Reject.
 * Mounted from AppProviders so it covers landing, auth, public QR, and dashboard.
 */
export function CookieConsentBanner() {
  const { needsConsent, decision, telemetryAvailable, accept, reject } = useCookieConsent();

  const { pathname } = useLocation();
  const publicPage = !pathname.startsWith('/dashboard');
  const notice = useRef<HTMLElement>(null);
  const space = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const element = notice.current;
    const spacer = space.current;
    if (!element || !spacer) return;
    const root = document.documentElement;
    const resize = () => {
      const height = element.offsetHeight + 'px';
      spacer.style.height = publicPage || !DEVICE_NAVIGATION_ENABLED ? height : '0px';
      if (!publicPage && DEVICE_NAVIGATION_ENABLED) root.style.setProperty('--dashboard-notice-height', height);
      if (publicPage) root.style.setProperty('--public-notice-height', height);
    };
    resize();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(resize);
    observer?.observe(element);
    return () => {
      observer?.disconnect();
      root.style.removeProperty('--dashboard-notice-height');
      if (publicPage) root.style.removeProperty('--public-notice-height');
    };
  }, [needsConsent, publicPage]);

  if (!needsConsent) return null;

  // Users who already answered the cookie notice are only asked about diagnostics.
  const telemetryOnly = telemetryAvailable && decision !== null;

  return (
    <div ref={space} className="shrink-0 print:hidden">
      <section
        ref={notice}
        data-dashboard-notice={(!publicPage && DEVICE_NAVIGATION_ENABLED) || undefined}
        data-public-notice={publicPage || undefined}
        aria-label="Cookie consent"
        className="print:hidden fixed inset-x-0 bottom-0 z-(--z-cookie-banner) border-t border-border max-h-[50dvh] overflow-y-auto bg-background/95 p-4 shadow-lg backdrop-blur supports-backdrop-filter:bg-background/90"
      >
        <div className="mx-auto flex max-w-4xl flex-col gap-3 sm:flex-row sm:items-end sm:justify-between sm:gap-6">
          <div className="space-y-1 text-sm text-muted-foreground">
            <p className={publicPage && !telemetryOnly ? 'sr-only' : 'font-medium text-foreground'}>
              {telemetryOnly ? 'Help improve EquipQR' : 'Cookies and browser storage'}
            </p>
            <p>
              {telemetryOnly
                ? null
                : 'We use cookies and browser storage for sign-in, security and optional preferences. '}
              {telemetryAvailable
                ? `Only with your permission, we use ${describeTelemetryProviders()}. No ad cookies. Change your choice in our `
                : 'No advertising or third-party tracking cookies. '}
              <Link
                to="/privacy-policy#cookies"
                target={publicPage ? '_blank' : undefined}
                rel={publicPage ? 'noopener noreferrer' : undefined}
                className="text-primary underline underline-offset-2"
              >
                Privacy Policy — Cookies<span className="sr-only">, Local Storage, and Session Data{publicPage && ' (opens in a new tab)'}</span>
              </Link>
              .
            </p>
          </div>
          <div className="flex flex-wrap gap-2 sm:shrink-0 sm:max-w-[46%]">
            <Button type="button" variant="outline" onClick={reject} className="min-h-11 h-auto flex-1 whitespace-normal leading-snug">
              {telemetryOnly ? 'No Thanks' : telemetryAvailable ? 'Essential Only' : 'Reject'}
            </Button>
            <Button type="button" onClick={accept} className="min-h-11 h-auto flex-1 whitespace-normal leading-snug">
              {telemetryOnly
                ? 'Yes, Help Us Improve'
                : telemetryAvailable
                  ? 'Accept All (Help Us Improve)'
                  : 'Accept'}
            </Button>
          </div>
        </div>
      </section>
    </div>
  );
}
