import { EvidenceLink } from '@/features/private-evidence/EvidenceLink';
import { DangerZoneSection } from '../components/DangerZoneSection';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { ArrowLeft, ArrowRight, ClipboardList } from 'lucide-react';
import { useOrganization } from '@/contexts/OrganizationContext';
import { useIncomingWorkspaceMergeRequests } from '../hooks/useIncomingWorkspaceMergeRequests';
import { useOrganizationIntegrationOAuthCallbacks } from '../hooks/useOrganizationIntegrationOAuthCallbacks';
import { OrganizationHubPage } from '../components/OrganizationHubPage';
import { OrganizationSettings } from '../components/OrganizationSettings';
import { OrganizationOverview } from '../components/OrganizationOverview';
import { SupportAccessCard } from '../components/SupportAccessCard';
import { ShopFiles } from '@/features/shop-files/ShopFiles';
import { usePermissions } from '@/hooks/usePermissions';
import {
  isShopAdmin,
  orgLinks,
  organizationSections as sections,
  type OrganizationSection,
} from '@/components/settings/settingsRoutes';

function ShopSettings({ section }: { section: OrganizationSection }) {
  const { currentOrganization: org, isLoading } = useOrganization();
  const { canManageOrganization } = usePermissions();
  useOrganizationIntegrationOAuthCallbacks();
  const requests = useIncomingWorkspaceMergeRequests(org?.id);
  const [title, description] = sections[section];
  const admin = isShopAdmin(org) && canManageOrganization();
  const owner = admin && org?.userRole === 'owner';
  const ownerOnly = section === '#support' || section === '#ownership';
  const personal = section === '#access';

  return (
    <OrganizationHubPage
      organization={org}
      isLoading={isLoading}
      title={title}
      description={name => description + ' ' + name + '.'}
      hasAccess={personal || (ownerOnly ? owner : admin)}
      incomingMergeRequests={requests}
      ownerOnly={ownerOnly}
      showHeader={section !== ''}
    >
      {organization => {
        if (personal && owner) return <Navigate replace to={orgLinks.ownership} />;
        if (personal && admin)
          return (
            <section className="settings-card space-y-3 p-5">
              <h2 className="font-semibold">Organization administrator</h2>
              <p className="text-sm text-muted-foreground">You can manage members and shop settings. Review roles in People & access.</p>
              <Link to={orgLinks.members} className="inline-flex min-h-11 items-center gap-2 text-sm font-medium underline">
                People &amp; access <ArrowRight size={15} aria-hidden />
              </Link>
              <DangerZoneSection key={organization.id} organization={organization} currentUserRole="admin" admins={[]} />
            </section>
          );
        if (personal && !admin)
          return (
            <section className="settings-card space-y-3 p-5">
              <h2 className="font-semibold">
                {organization.isSupportAccess ? 'Temporary support access' : 'Organization member'}
              </h2>
              <p className="text-sm text-muted-foreground">
                Contact an owner or admin to change your access. Your personal settings apply across
                organizations.
              </p>
              <Link
                to="/dashboard/teams"
                className="inline-flex items-center gap-2 text-sm font-medium hover:underline"
              >
                View teams <ArrowRight size={15} aria-hidden />
              </Link>
              {!organization.isSupportAccess && organization.userRole === 'member' && (
                <DangerZoneSection key={organization.id} organization={organization} currentUserRole="member" admins={[]} />
              )}
            </section>
          );
        if (section === '#support') return <SupportAccessCard organizationId={organization.id} />;
        if (section === '#data')
          return (
            <>
              <Link
                className="settings-card flex items-center gap-4 p-5 hover:bg-muted"
                to={orgLinks.requests}
              >
                <ClipboardList className="shrink-0" aria-hidden />
                <div className="flex-1">
                  <h2 className="font-semibold">Privacy requests</h2>
                  <p className="text-sm text-muted-foreground">
                    Review requests for personal data, verify identities and track deadlines.
                  </p>
                </div>
                <ArrowRight size={18} aria-hidden />
              </Link>
              <EvidenceLink org={organization.id} />
              <div className="settings-card px-5">
                <ShopFiles
                  key={organization.id}
                  org={organization.id}
                  name={organization.name}
                  owner={owner}
                />
              </div>
            </>
          );
        if (section === '') return <OrganizationOverview organization={organization} />;
        return (
          <>
            <Link
              to={orgLinks.overview}
              className="inline-flex items-center gap-2 text-sm font-medium hover:underline"
            >
              <ArrowLeft size={16} aria-hidden />
              Overview
            </Link>
            <div className="settings-card p-5">
              <OrganizationSettings
                key={organization.id + section}
                organization={organization}
                currentUserRole={organization.userRole}
                section={section}
              />
            </div>
          </>
        );
      }}
    </OrganizationHubPage>
  );
}

export default function Organization() {
  const { hash, search } = useLocation();
  // Forward legacy deep links before processing any OAuth result. Only the
  // destination should consume callback parameters and show a toast.
  if (hash === '#members' || hash === '#integrations') {
    const pathname = hash === '#members' ? orgLinks.members : orgLinks.integrations;
    return <Navigate to={{ pathname, search }} replace />;
  }
  const section = Object.hasOwn(sections, hash) ? (hash as OrganizationSection) : '';
  return <ShopSettings section={section} />;
}
