import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import type { ReactNode } from 'react';
import type { SimpleOrganization } from '@/contexts/SimpleOrganizationContext';
import type { WorkspaceMergeRequest } from '@/features/organization/types/workspacePersonalOrgMerge';
import RestrictedOrganizationAccess from '@/features/organization/components/RestrictedOrganizationAccess';
import { WorkspaceMergeRequestsCard } from '@/features/organization/components/WorkspaceMergeRequestsCard';
import Page from '@/components/layout/Page';

interface OrganizationHubPageProps {
  organization: SimpleOrganization | null;
  isLoading: boolean;
  title: string;
  showHeader?: boolean;
  description: (organizationName: string) => string;
  /** Whether the current user may see this page's content. */
  hasAccess: boolean;
  ownerOnly?: boolean;
  /**
   * Incoming personal-org merge requests. When given, they are shown above the
   * content, and users without access can still review them.
   */
  incomingMergeRequests?: WorkspaceMergeRequest[];
  children: (organization: SimpleOrganization) => ReactNode;
}

/** Shared shell for the organization hub pages (settings, members, integrations). */
export const OrganizationHubPage = ({
  organization,
  isLoading,
  title,
  showHeader = true,
  description,
  hasAccess,
  ownerOnly,
  incomingMergeRequests = [],
  children,
}: OrganizationHubPageProps) => {
  useDocumentTitle(title);
  if (isLoading || !organization) {
    return (
      <Page maxWidth="7xl" padding="responsive">
        <div className="space-y-4 sm:space-y-6">
          <div>
            <h1 data-route-heading="true" tabIndex={-1} className="text-2xl sm:text-3xl font-bold tracking-tight">{title}</h1>
            <p className="text-sm sm:text-base text-muted-foreground">Loading...</p>
          </div>
        </div>
      </Page>
    );
  }

  const mergeRequestsCard =
    incomingMergeRequests.length > 0 ? (
      <WorkspaceMergeRequestsCard workspaceOrgId={organization.id} requests={incomingMergeRequests} />
    ) : null;

  if (!hasAccess) {
    if (mergeRequestsCard) {
      return (
        <Page maxWidth="7xl" padding="responsive">
          <div className="space-y-4 sm:space-y-6">
            <div>
              <h1 data-route-heading="true" tabIndex={-1} className="text-2xl sm:text-3xl font-bold tracking-tight">Personal Organization Merge</h1>
              <p className="text-sm sm:text-base text-muted-foreground mt-1">
                Review a request to merge your personal data into {organization.name}.
              </p>
            </div>
            {mergeRequestsCard}
          </div>
        </Page>
      );
    }

    return (
      <Page maxWidth="7xl" padding="responsive">
        <RestrictedOrganizationAccess currentOrganizationName={organization.name} ownerOnly={ownerOnly} />
      </Page>
    );
  }

  return (
    <Page maxWidth="7xl" padding="responsive">
      <div className="space-y-4 sm:space-y-6">
        {mergeRequestsCard}

        {showHeader && (
          <div>
            <div className="settings-eyebrow text-muted-foreground">Organization</div>
            <h1 data-route-heading="true" tabIndex={-1} className="text-2xl font-bold sm:text-3xl">{title}</h1>
            <p className="mt-1 text-sm text-muted-foreground">{description(organization.name)}</p>
          </div>
        )}

        {children(organization)}
      </div>
    </Page>
  );
};
