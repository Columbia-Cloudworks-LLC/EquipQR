import React from 'react';
import { Navigate } from 'react-router-dom';
import { Loader2, AlertCircle, ArrowRight, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { useQRRedirectWithOrgSwitch } from '@/hooks/useQRRedirectWithOrgSwitch';
import { useScanFeedback } from '@/hooks/useScanFeedback';
import { logger } from '@/utils/logger';

interface QRRedirectHandlerProps {
  equipmentId?: string | undefined;
  inventoryItemId?: string | undefined;
  workOrderId?: string | undefined;
}

export const QRRedirectHandler: React.FC<QRRedirectHandlerProps> = ({ equipmentId, inventoryItemId, workOrderId }) => {
  const [shouldNavigate, setShouldNavigate] = React.useState(false);
  const [navigationTarget, setNavigationTarget] = React.useState<string | null>(null);
  const { triggerFeedback } = useScanFeedback();

  const { state, isSwitchingOrg, handleOrgSwitch, retry } = useQRRedirectWithOrgSwitch({
    equipmentId,
    inventoryItemId,
    workOrderId,
    onComplete: (targetPath) => {
      triggerFeedback();
      // Allow parent component to run any additional logic here (analytics, toasts, etc.)
      if (import.meta.env.DEV) {
        logger.info('QR redirect complete, navigating', { targetPath });
      }
      setNavigationTarget(targetPath);
      setShouldNavigate(true);
    }
  });

  // Loading state
  if (state.isLoading) {
    return (
      <div id="main-content" role="main" tabIndex={-1} className="min-h-screen flex items-center justify-center bg-background">
        <Card className="w-full max-w-md mx-4">
          <CardContent className="pt-6">
            <div className="flex flex-col items-center space-y-4">
              <Loader2 className="h-8 w-8 animate-spin text-primary" />
              <div className="text-center">
                <p className="text-sm text-muted-foreground">
                  Verifying access...
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  // Direct navigation cases
  if (shouldNavigate && navigationTarget) {
    return <Navigate to={navigationTarget} replace />;
  }

  if (state.needsAuth && state.targetPath) {
    return <Navigate to={state.targetPath} replace />;
  }

  // Organization switch required
  const orgInfo = state.equipmentInfo || state.inventoryInfo || state.workOrderInfo;
  if (state.needsOrgSwitch && orgInfo) {
    const itemLabel = state.equipmentInfo ? 'equipment' : state.workOrderInfo ? 'work order' : 'item';
    const itemTypeLabel = state.equipmentInfo ? 'Equipment' : state.workOrderInfo ? 'Work order' : 'Inventory item';
    return (
      <div id="main-content" role="main" tabIndex={-1} className="min-h-screen flex items-center justify-center bg-background p-4">
        <Card className="w-full max-w-md">
          <CardHeader className="text-center">
            <CardTitle as="h1" className="flex items-center justify-center space-x-2">
              <ArrowRight className="h-5 w-5 text-primary" />
              <span>Organization Switch Required</span>
            </CardTitle>
            <CardDescription>
              This {itemLabel} belongs to a different organization
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
              <div className="text-center space-y-2">
                <p className="text-sm text-muted-foreground">
                  {itemTypeLabel} found in:
                </p>
                <p className="font-medium text-foreground">
                  {orgInfo.organizationName}
                </p>
                <p className="text-xs text-muted-foreground">
                  Your role: {orgInfo.userRole}
                </p>
              </div>

            <div className="flex flex-col space-y-2">
              <Button 
                onClick={handleOrgSwitch}
                disabled={isSwitchingOrg}
                className="w-full"
              >
                {isSwitchingOrg ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Switching...
                  </>
                ) : (
                  <>
                    <ArrowRight className="mr-2 h-4 w-4" />
                    Switch & Continue
                  </>
                )}
              </Button>
              
              <Button 
                variant="outline" 
                onClick={() => window.location.href = '/dashboard'}
                className="w-full"
              >
                Cancel
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  // Error state with retry option
  if (state.error) {
    return (
      <div id="main-content" role="main" tabIndex={-1} className="min-h-screen flex items-center justify-center bg-background p-4">
        <Card className="w-full max-w-md">
          <CardHeader className="text-center">
            <CardTitle as="h1" className="flex items-center justify-center space-x-2 text-destructive">
              <AlertCircle className="h-5 w-5" />
              <span>Access Error</span>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <Alert variant="destructive">
              <AlertCircle className="h-4 w-4" />
              <AlertDescription>
                {state.error}
              </AlertDescription>
            </Alert>

            <div className="flex flex-col space-y-2">
              <Button 
                onClick={retry}
                variant="outline"
                className="w-full"
              >
                <RefreshCw className="mr-2 h-4 w-4" />
                Try Again
              </Button>
              
              <Button 
                onClick={() => window.location.href = '/dashboard'}
                className="w-full"
              >
                Go to Dashboard
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  // Still processing - show loading while waiting for onComplete to trigger navigation
  // Only show this if navigation hasn't already been triggered
  if (state.canProceed && state.targetPath && !shouldNavigate) {
    return (
      <div id="main-content" role="main" tabIndex={-1} className="min-h-screen flex items-center justify-center bg-background">
        <Card className="w-full max-w-md mx-4">
          <CardContent className="pt-6">
            <div className="flex flex-col items-center space-y-4">
              <Loader2 className="h-8 w-8 animate-spin text-primary" />
              <p className="text-sm text-muted-foreground">Redirecting...</p>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  // Fallback to dashboard if no other conditions match
  return <Navigate to="/dashboard" replace />;
};