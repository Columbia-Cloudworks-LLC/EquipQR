import { Link, useLocation } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { useOrganization } from '@/contexts/OrganizationContext';
import OrganizationSwitcher from '@/features/organization/components/OrganizationSwitcher';
import { OrganizationSubnav } from '@/features/organization/components/OrganizationSubnav';
import { personalItems, selectedSettingsPath } from './settingsRoutes';
import { confirmSettingsNavigation } from './useSettingsDraft';

export function SettingsNav() {
  const { currentOrganization } = useOrganization();
  const { pathname, hash } = useLocation();
  const active = selectedSettingsPath(pathname, hash);
  return (
    <nav className="settings-nav" aria-label="Main navigation">
      <div className="settings-caption">My account</div>
      {personalItems.map(({ label, icon: Icon, to }) => (
        <Link key={to} to={to} aria-current={active === to ? 'page' : undefined}>
          <Icon size={17} aria-hidden />
          {label}
        </Link>
      ))}
      {currentOrganization && (
        <>
          <div className="settings-caption border-t border-white/10 mt-4 pt-5">Organization</div>
          <OrganizationSwitcher
            key={currentOrganization.id}
            variant="settings"
            beforeSwitch={confirmSettingsNavigation}
            className="mb-2 border border-white/10 bg-white/5 text-white hover:bg-white/10 hover:text-white"
          />
          <OrganizationSubnav />
        </>
      )}
      <div className="mt-auto pt-6">
        <Link to="/dashboard">
          <ArrowLeft size={17} aria-hidden />
          Back to dashboard
        </Link>
      </div>
    </nav>
  );
}
