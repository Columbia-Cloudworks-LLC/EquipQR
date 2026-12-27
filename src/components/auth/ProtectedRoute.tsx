
import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '@/hooks/useAuth';
import { PageSkeleton } from '@/components/ui/PageSkeleton';
import { accountPath, accountSection, organizationSections, orgLinks } from '@/components/settings/settingsRoutes';
import { isSafeRedirectPath, savePendingRedirect } from '@/utils/redirectValidation';
import { logger } from '@/utils/logger';

interface ProtectedRouteProps {
  children: React.ReactNode;
  loadingFallback?: React.ReactNode;
}

const ProtectedRoute: React.FC<ProtectedRouteProps> = ({ children, loadingFallback }) => {
  const { user, isLoading, reviewGoogleTerms, recoveringPassword } = useAuth();
  const location = useLocation();

  // Debugging logs for auth state (dev only to prevent PII logging)
  if (import.meta.env.DEV) {
    logger.debug('ProtectedRoute auth state', {
      user: user ? `${user.email} (${user.id})` : 'null',
      isLoading,
      timestamp: new Date().toISOString()
    });
  }

  if (isLoading) {
    if (loadingFallback) {
      return <>{loadingFallback}</>;
    }
    return (
      <div className="min-h-screen bg-background">
        <div role="status" aria-label="Checking authentication" className="sr-only">
          Verifying access before opening protected content.
        </div>
        <PageSkeleton />
      </div>
    );
  }

  if (recoveringPassword) return <Navigate to="/auth/reset-password" replace />;

  if (!user || reviewGoogleTerms) {
    if (import.meta.env.DEV) {
      logger.info('ProtectedRoute redirecting to auth');
    }
    
    // Only known settings anchors may travel through storage and the OAuth callback.
    // Arbitrary fragments can carry credentials, including password recovery tokens.
    const path = location.pathname.replace(/\/+$/, '');
    const { hash } = location;
    const isSection = path === accountPath
      ? hash === '#' + accountSection(hash)
      : (path === orgLinks.overview || path === orgLinks.overview + '/settings') &&
        Object.prototype.hasOwnProperty.call(organizationSections, hash);
    const currentUrl = location.pathname + location.search + (isSection ? hash : '');
    if (currentUrl !== '/' && currentUrl !== '/auth') {
      const saved = savePendingRedirect(currentUrl);
      // Keep private credentials out of the sign-in and OAuth URLs.
      if (!saved && isSafeRedirectPath(currentUrl) && /^\/dashboard(?:\/|$)/.test(path) &&
          !Array.from(new URLSearchParams(location.search).keys()).some(key => /token|code|secret|password|signature/i.test(key))) {
        return <Navigate to={'/auth?next=' + encodeURIComponent(currentUrl)} replace />;
      }
    }
    
    return <Navigate to="/auth" replace />;
  }

  if (import.meta.env.DEV) {
    logger.info('ProtectedRoute access granted');
  }
  return <>{children}</>;
};

export default ProtectedRoute;
