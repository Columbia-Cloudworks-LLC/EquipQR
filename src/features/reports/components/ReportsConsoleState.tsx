import { Link } from 'react-router-dom';
import React from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { ShieldX, Building2 } from 'lucide-react';
import Page from '@/components/layout/Page';
import PageHeader from '@/components/layout/PageHeader';

interface ReportsConsoleStateProps {
  variant: 'no-organization' | 'access-restricted';
}

/**
 * Empty/restricted states styled to match the Fleet Export Console.
 */
export const ReportsConsoleState: React.FC<ReportsConsoleStateProps> = ({ variant }) => {
  const isNoOrg = variant === 'no-organization';

  return (
    <Page maxWidth="7xl" padding="responsive">
      <div className="space-y-6">
        <PageHeader
          title="Reports"
        />

        <Card>
          <CardContent className="py-10">
            <div className="mx-auto max-w-md text-center">
              {isNoOrg ? (
                <Building2 className="mx-auto mb-4 h-12 w-12 text-muted-foreground" aria-hidden />
              ) : (
                <ShieldX className="mx-auto mb-4 h-12 w-12 text-muted-foreground" aria-hidden />
              )}
              <h2 className="text-lg font-semibold">
                {isNoOrg ? 'No Organization Selected' : 'Access Restricted'}
              </h2>
              <p className="mt-2 text-sm text-muted-foreground">
                {isNoOrg
                  ? 'Choose an organization from the header to view available export modules and record counts.'
                  : 'Fleet exports require an organization owner or admin. Team exports require a requestor or viewer role. Ask your admin for the report you need.'}
              </p>
              <Link className="mt-4 inline-flex min-h-11 items-center text-primary underline" to="/dashboard">
                Back to Home
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>
    </Page>
  );
};
