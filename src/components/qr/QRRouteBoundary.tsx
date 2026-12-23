import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { parseEquipQRTarget } from '@/utils/qr';

/** Resolve direct links and legacy stickers before mounting a page that fetches data. */
export function QRRouteBoundary({ children }: { children?: ReactNode }) {
  const { pathname, search } = useLocation();
  const target = parseEquipQRTarget(pathname + search);
  if (!target.ok) return <main role="alert">{target.message}</main>;
  if (target.kind === 'equipment' && !pathname.startsWith('/qr/equipment/')) {
    return <Navigate replace to={target.path} />;
  }
  return <div key={target.path} className="contents">{children}</div>;
}
