import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useOrganization } from '@/contexts/OrganizationContext';
import { Card, CardContent } from '@/components/ui/card';
import { AlertCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface RestrictedOrganizationAccessProps {
  currentOrganizationName: string;
  ownerOnly?: boolean;
}

const RestrictedOrganizationAccess: React.FC<RestrictedOrganizationAccessProps> = ({
  currentOrganizationName,
  ownerOnly = false,
}) => {
  const { organizations, switchOrganization } = useOrganization();
  const navigate = useNavigate();

  // Find organizations where user is an owner
  const ownedOrganizations = organizations.filter(org => org.userRole === 'owner' && org.userStatus === 'active');

  const handleSwitchToOwnedOrganization = async (id: string) => {
    if (await switchOrganization(id) !== false) navigate('/dashboard/organization');
  };

  return (
    <div className="space-y-4 wrap-anywhere sm:space-y-6">
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Organization Management</h1>
        <p className="text-sm sm:text-base text-muted-foreground mt-1">
          Access restricted for {currentOrganizationName}
        </p>
      </div>

      <Card className="max-w-2xl">
        <CardContent className="pt-6">
          <div className="flex items-start space-x-4">
            <AlertCircle className="h-6 w-6 text-warning mt-0.5 flex-shrink-0" />
            <div className="min-w-0 flex-1 space-y-4">
              <div>
                <h3 className="font-semibold text-foreground">
                  {ownerOnly ? 'Owner Access Required' : 'Administrator Access Required'}
                </h3>
                <p className="text-muted-foreground mt-2">
                  {ownerOnly
                    ? 'Only the organization owner can manage this page. Contact the owner for help.'
                    : 'Ask an owner or administrator to help you with these settings.'}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" className="h-auto min-h-11 max-w-full whitespace-normal" asChild>
                  <Link to="/dashboard">Back to dashboard</Link>
                </Button>
                {ownedOrganizations.map(org => (
                  <Button key={org.id} variant="link" className="h-auto min-h-11 max-w-full whitespace-normal wrap-anywhere"
                    onClick={() => void handleSwitchToOwnedOrganization(org.id)}>
                    Switch to {org.name}
                  </Button>
                ))}
              </div>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
};

export default RestrictedOrganizationAccess;
