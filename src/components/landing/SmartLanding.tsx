import React, { Suspense, lazy, useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '@/hooks/useAuth';
import { PageSEO } from '@/components/seo/PageSEO';
import { Loader2 } from 'lucide-react';
import {
  clearPendingRedirect,
  getPendingRedirect,
  getSafeRedirectPath,
} from '@/utils/redirectValidation';

const Landing = lazy(() => import('@/pages/Landing'));

/**
 * Smart landing page that conditionally renders based on authentication state.
 *
 * - For unauthenticated visitors: Displays the public marketing landing page immediately,
 *   with no dependency on auth resolution. The hero must never be gated on isLoading —
 *   when supabase-js retries a stale token refresh, that loop can take 13–60+s and
 *   would produce a fully black viewport for all visitors. See issue #671.
 * - For authenticated users visiting the root without a section link: Honors `pendingRedirect` (e.g. QR scan after Google OAuth)
 *   when present; otherwise redirects to the dashboard once auth resolves. A brief
 *   flash of the hero while the redirect effect fires is the accepted trade-off.
 *
 * Workspace onboarding is voluntary — users connect their Google Workspace from
 * Organization Settings rather than being prompted on first login.
 */
const SmartLanding = () => {
  const { user, isLoading } = useAuth();
  const navigate = useNavigate();
  const { hash } = useLocation();
  // Header, footer and feature guides link directly to public home sections.
  const redirect = !isLoading && !!user && !['#main-content', '#features', '#how-it-works', '#pricing', '#customers', '#about', '#data', '#comparison'].includes(hash);

  useEffect(() => {
    // Guard on !isLoading so we don't redirect prematurely while auth is resolving.
    if (redirect) {
      const pendingRedirect = getPendingRedirect();
      if (pendingRedirect) {
        clearPendingRedirect();
        navigate(getSafeRedirectPath(pendingRedirect, '/dashboard'), { replace: true });
        return;
      }
      navigate('/dashboard', { replace: true });
    }
  }, [redirect, navigate]);

  // Keep public sections available to signed-in visitors too.
  // The useEffect above will navigate to /dashboard on the next tick.
  if (redirect) {
    return null;
  }

  // Public marketing page — renders unconditionally for all other cases:
  //   • isLoading=true, user=null  (fresh visitor, auth still initialising)
  //   • isLoading=true, user=set   (session found but refresh in progress — brief hero flash)
  //   • isLoading=false, user=null (unauthenticated visitor)
  return (
    <>
      <PageSEO
        title="EquipQR | Free Work Order Software for Heavy Equipment Repair Shops"
        description="Replace paper work orders with QR tags. Track heavy equipment, parts, labor and preventive maintenance on your phone. Start for $0 a month."
        path="/"
      />
      <Suspense
        fallback={
          <div
            className="flex min-h-[50vh] items-center justify-center bg-background"
            data-route-loading
            role="status"
            aria-label="Loading page"
          >
            <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
          </div>
        }
      >
        <Landing />
      </Suspense>
    </>
  );
};

export default SmartLanding;
