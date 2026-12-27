/**
 * Shared page states for public token-gated forms: loading, unavailable
 * link, and post-submit confirmation.
 */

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
      <Card className="w-full max-w-md border-t-4 border-t-primary">
        <CardHeader>
          <ScanLine className="mb-3 size-8 text-primary" aria-hidden />
          <CardTitle as="h1">Can’t open this form</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p role="alert">{message}</p>
          <p className="text-sm text-muted-foreground">Check your connection and try again. If the link still fails, ask the shop for a new QR code.</p>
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
      <Card className="max-w-md w-full">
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
