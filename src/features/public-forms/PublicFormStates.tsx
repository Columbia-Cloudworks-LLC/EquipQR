/**
 * Shared page states for public token-gated forms: loading, unavailable
 * link, and post-submit confirmation.
 */

import type { PublicFormGeolocation } from './usePublicFormClientContext';
import { CheckCircle2, ScanLine } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

export function PublicFormPanel({ children, submitting }: { children: React.ReactNode; submitting: boolean }) {
  return (
    <main id="main-content" tabIndex={-1} className="min-h-screen bg-background p-4 pb-24 max-w-lg mx-auto [overflow-wrap:anywhere]">
      <fieldset className="min-w-0 space-y-4" disabled={submitting} inert={submitting} aria-busy={submitting}>
        {children}
      </fieldset>
    </main>
  );
}

export function LocationChoice({ gpsStatus, requestLocation, clearLocation }: Pick<
  PublicFormGeolocation, 'gpsStatus' | 'requestLocation' | 'clearLocation'
>) {
  const included = gpsStatus === 'granted';
  const pending = gpsStatus === 'pending';
  return (
    <div className="space-y-2">
      <p className="text-sm font-medium">Location (optional)</p>
      <p role="status" className="text-sm text-muted-foreground">
        {pending ? 'Requesting location…' : included ? 'Your location will be shared with the shop.'
          : gpsStatus === 'denied' ? 'Location unavailable or restricted. You can submit without it.'
          : 'Share your current location with the shop for this submission only.'}
      </p>
      <Button type="button" variant="outline" className="min-h-11"
        onClick={pending || included ? clearLocation : () => void requestLocation()}>
        {pending ? 'Cancel location request' : included ? 'Remove location' : 'Add location'}
      </Button>
    </div>
  );
}

export function PublicFormLoadingState({ message }: { message: string }) {
  return (
    <main id="main-content" tabIndex={-1} className="min-h-screen flex items-center justify-center p-4">
      <p role="status" className="text-muted-foreground">{message}</p>
    </main>
  );
}

export function PublicFormErrorState({ message }: { message: string }) {
  return (
    <main id="main-content" tabIndex={-1} className="min-h-screen flex items-center justify-center p-4">
      <Card className="w-full max-w-md rounded-lg border-t-4 border-t-primary">
        <CardHeader>
          <ScanLine className="mb-3 size-8 text-primary" aria-hidden />
          <CardTitle as="h1">Can’t open this form</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p role="alert">{message}</p>
          <Button className="min-h-11 w-full" onClick={() => window.location.reload()}>Try again</Button>
        </CardContent>
      </Card>
    </main>
  );
}

export function PublicFormSuccessCard({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <main id="main-content" tabIndex={-1} className="min-h-screen flex items-center justify-center p-4 bg-background">
      <Card className="max-w-md w-full rounded-lg border-t-4 border-t-primary">
        <CardHeader className="text-center space-y-3">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-primary/10">
            <CheckCircle2 className="h-7 w-7 text-primary" aria-hidden />
          </div>
          <CardTitle as="h1">{title}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm text-muted-foreground text-center">
          {children}
        </CardContent>
      </Card>
    </main>
  );
}
