import { Fragment, type ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { PageSEO } from '@/components/seo/PageSEO';
import { parseEquipQRTarget } from '@/utils/qr';

/** Resolve direct links and legacy stickers before mounting a page that fetches data. */
export function QRRouteBoundary({ children }: { children?: ReactNode }) {
  const { pathname, search } = useLocation();
  const target = parseEquipQRTarget(pathname + search);
  if (!target.ok) {
    return (
      <main id="main-content" tabIndex={-1} className="mx-auto max-w-md px-4 py-16">
        <PageSEO title="Check the QR code" noindex />
        <h1 className="border-t-4 border-primary pt-5 text-2xl font-semibold">Check the QR code</h1>
        <p role="alert" className="my-4">{target.message}</p>
        <p className="text-muted-foreground">Scan the whole label again or ask the shop for a replacement.</p>
        <a href="/support" className="mt-4 inline-flex min-h-11 items-center text-primary underline">Get help</a>
      </main>
    );
  }
  if (target.kind === 'equipment' && !pathname.startsWith('/qr/equipment/')) {
    return <Navigate replace to={target.path} />;
  }
  const title = target.kind === 'quickForm' ? 'Quick form'
    : target.kind === 'operatorCheckIn' ? 'Daily check-in' : 'Scan a QR code';
  return (
    <Fragment key={target.path}>
      <PageSEO title={title} noindex />
      {children}
    </Fragment>
  );
}
