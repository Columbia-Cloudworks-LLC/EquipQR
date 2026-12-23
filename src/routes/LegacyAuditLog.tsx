import { Navigate, useLocation } from 'react-router-dom';

export function LegacyAuditLog() {
  const { search, hash } = useLocation();
  return <Navigate to={{ pathname: '/dashboard/organization/audit-log', search, hash }} replace />;
}
