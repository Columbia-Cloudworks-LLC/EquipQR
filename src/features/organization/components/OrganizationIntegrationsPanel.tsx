import React, { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { QuickBooksIntegration } from './QuickBooksIntegration';
import { GoogleWorkspaceIntegration } from './GoogleWorkspaceIntegration';
import { GoogleWorkspaceExportDestinationCard } from './GoogleWorkspaceExportDestinationCard';

interface OrganizationIntegrationsPanelProps {
  currentUserRole: 'owner' | 'admin' | 'member';
}

const OrganizationIntegrationsPanel: React.FC<OrganizationIntegrationsPanelProps> = ({
  currentUserRole,
}) => {
  const { hash } = useLocation();
  useEffect(() => {
    if (!['#workspace', '#drive', '#quickbooks'].includes(hash)) return;
    const frame = requestAnimationFrame(() => document.getElementById(hash.slice(1))?.scrollIntoView?.());
    return () => cancelAnimationFrame(frame);
  }, [hash]);

  return (
    <div className="space-y-4">
      <div id="workspace" className="scroll-mt-4">
        <GoogleWorkspaceIntegration currentUserRole={currentUserRole} />
      </div>
      <div id="drive" className="scroll-mt-4">
        <GoogleWorkspaceExportDestinationCard currentUserRole={currentUserRole} />
      </div>
      <div id="quickbooks" className="scroll-mt-4">
        <QuickBooksIntegration currentUserRole={currentUserRole} />
      </div>
    </div>
  );
};

export default OrganizationIntegrationsPanel;
