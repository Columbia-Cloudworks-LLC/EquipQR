import { useLayoutEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { useCookieConsent } from '@/contexts/CookieConsentContext';
import { describeTelemetryProviders } from '@/lib/telemetryConsent';

/**
 * Global first-visit cookies / browser-storage notice with Accept and Reject.
 * Mounted from AppProviders so it covers landing, auth, public QR, and dashboard.
 */
export function CookieConsentBanner() {
  const { needsConsent, decision, telemetryAvailable, accept, reject } = useCookieConsent();

  const notice = useRef<HTMLElement>(null);
  const space = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const element = notice.current;
    const spacer = space.current;
    if (!element || !spacer) return;
    const resize = () => { spacer.style.height = element.offsetHeight + 'px'; };
    resize();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    return () => observer.disconnect();
  }, [needsConsent]);

  if (!needsConsent) return null;

  // Users who already answered the cookie notice are only asked about diagnostics.
  const telemetryOnly = telemetryAvailable && decision !== null;

  return (
    <div ref={space} className="shrink-0 print:hidden">
      <section
        ref={notice}
        aria-label="Cookie consent"
        className="print:hidden fixed inset-x-0 bottom-0 z-(--z-cookie-banner) border-t border-border max-h-[50dvh] overflow-y-auto bg-background/95 p-4 shadow-lg backdrop-blur supports-backdrop-filter:bg-background/90"
      >
        <div className="mx-auto flex max-w-4xl flex-col gap-3 sm:flex-row sm:items-end sm:justify-between sm:gap-6">
          <div className="space-y-1 text-sm text-muted-foreground">
            <p className="font-medium text-foreground">
              {telemetryOnly ? 'Help improve EquipQR' : 'Cookies and browser storage'}
            </p>
            <p>
              {telemetryOnly
                ? null
                : 'EquipQR uses cookies and browser storage for sign-in, security, and optional preferences such as sidebar layout. '}
              {telemetryAvailable
                ? `With your permission, we also use ${describeTelemetryProviders()}. These load only if you agree. You can turn them off in the cookies section of our Privacy Policy. We do not use advertising cookies. See `
                : 'We do not use advertising or third-party tracking cookies. See '}
              <Link
                to="/privacy-policy#cookies"
                className="text-primary underline underline-offset-2"
              >
                Privacy Policy — Cookies, Local Storage, and Session Data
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
