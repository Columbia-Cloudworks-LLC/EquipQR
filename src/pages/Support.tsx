import type React from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  Mail,
  MessageSquare,
  Bug,
  Activity,
  BookOpen,
} from "lucide-react";
import { ExternalLink } from "@/components/ui/external-link";
import LandingHeader from "@/components/landing/LandingHeader";
import LegalFooter from "@/components/layout/LegalFooter";
import Page from "@/components/layout/Page";
import PageHeader from "@/components/layout/PageHeader";
import MyTickets from "@/features/tickets/components/MyTickets";
import { useBugReport } from "@/features/tickets/context/BugReportContext";
import { SUPPORT_DOCS_URL } from "@/lib/documentationUrl";

interface ContactSectionProps {
  /**
   * When true, show the dashboard-only bug report CTA.
   */
  withBugReport?: boolean;
  /**
   * Callback used by the dashboard variant to open the ticket dialog.
   */
  onReportIssue?: () => void;
}

/**
 * Shared "Get Help" card with channels, response time, and (optionally) the
 * Report an Issue CTA that only exists on the dashboard variant.
 */
const ContactSection: React.FC<ContactSectionProps> = ({
  withBugReport = false,
  onReportIssue,
}) => (
  <Card>
    <CardHeader>
      <CardTitle className="flex items-center gap-2">
        <Mail className="h-5 w-5" />
        Get Help
      </CardTitle>
      <CardDescription>
        We reply to support requests within 24 hours.
      </CardDescription>
    </CardHeader>
    <CardContent>
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-3">
          <div className="flex items-start gap-2">
            <Activity className="mt-1 h-4 w-4 shrink-0 text-muted-foreground" />
            <ExternalLink href="https://status.equipqr.app" className="text-primary">
              Check system status
            </ExternalLink>
          </div>
          <div className="flex items-start gap-2">
            <MessageSquare className="mt-1 h-4 w-4 shrink-0 text-muted-foreground" />
            <div className="min-w-0">
              Email support at{' '}
              <a
                href="mailto:nicholas.king@columbiacloudworks.com"
                className="[overflow-wrap:anywhere] text-primary hover:underline"
              >
                nicholas.king@columbiacloudworks.com
              </a>
            </div>
          </div>
        </div>
        {withBugReport && onReportIssue ? (
          <div className="pt-2 border-t">
            <p className="text-sm text-muted-foreground mb-3">
              Something broken? Report it. Session diagnostics attach
              automatically. No personal data in the dump.
            </p>
            <Button variant="outline" onClick={onReportIssue}>
              <Bug className="mr-2 h-4 w-4" />
              Report an Issue
            </Button>
          </div>
        ) : null}
      </div>
    </CardContent>
  </Card>
);

const HelpCenterCard: React.FC = () => (
  <Card>
    <CardHeader>
      <CardTitle className="flex items-center gap-2">
        <BookOpen className="h-5 w-5" />
        EquipQR Help Center
      </CardTitle>
      <CardDescription>
          Find instructions for scanning equipment, logging repairs and managing your shop.
      </CardDescription>
    </CardHeader>
    <CardContent>
      <Button asChild>
        <ExternalLink
          href={SUPPORT_DOCS_URL}
          className="inline-flex items-center gap-2"
          showIcon={false}
        >
          Browse guides
        </ExternalLink>
      </Button>
    </CardContent>
  </Card>
);

/**
 * Dashboard variant. Ticket hub for signed-in users (report issue, my tickets).
 * Documentation lives on equipqr.info.
 */
export const DashboardSupport: React.FC = () => {
  const { openBugReport } = useBugReport();

  return (
    <Page maxWidth="7xl" padding="responsive">
      <div className="space-y-6">
        <PageHeader
          title="Support"
          description="Report issues, track your tickets, and reach the EquipQR team. Product guides live on the Help Center."
        />

        <HelpCenterCard />

        <ContactSection withBugReport onReportIssue={openBugReport} />

        <MyTickets />
      </div>
    </Page>
  );
};

/**
 * Public variant at /support. Contact channels and link to the Help Center;
 * no ticket controls (those require a signed-in account).
 */
const Support: React.FC = () => {
  return (
    <div className="min-h-screen bg-background">
      <LandingHeader />
      <div className="container mx-auto p-6 max-w-4xl mt-16">
        <div className="space-y-6">
          <h1 className="text-3xl font-bold">Support</h1>

          <HelpCenterCard />

          <ContactSection />

          <section className="flex flex-wrap items-center justify-between gap-4 border-t pt-6">
            <h2 className="text-lg font-semibold">Set up your first machine</h2>
            <Button asChild>
              <a href="/auth?tab=signup">Create a free account</a>
            </Button>
          </section>
        </div>
      </div>
      <LegalFooter />
    </div>
  );
};

export default Support;
