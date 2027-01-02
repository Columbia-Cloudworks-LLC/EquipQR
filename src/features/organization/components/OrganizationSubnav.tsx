import { Link, useLocation } from 'react-router-dom';
import { useOrganization } from '@/contexts/OrganizationContext';
import { organizationItems, selectedSettingsPath } from '@/components/settings/settingsRoutes';

export function OrganizationSubnav() {
  const { currentOrganization } = useOrganization();
  const { pathname, hash } = useLocation();
  const active = selectedSettingsPath(pathname, hash);

  return (
    <div role="group" aria-label="Organization sections">
      {organizationItems(currentOrganization).map(({ to, label, icon: Icon }) => (
        <Link key={to} to={to} aria-current={active === to ? 'page' : undefined}>
          <Icon size={17} aria-hidden />{label}
        </Link>
      ))}
    </div>
  );
}
