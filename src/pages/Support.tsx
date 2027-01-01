import type React from "react";
import { Suspense } from "react";
import { lazyWithRetry } from "@/routes/lazyWithRetry";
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
import { PageSEO } from "@/components/seo/PageSEO";
import LandingHeader from "@/components/landing/LandingHeader";
import LegalFooter from "@/components/layout/LegalFooter";
import Page from "@/components/layout/Page";
import PageHeader from "@/components/layout/PageHeader";
import MyTickets from "@/features/tickets/components/MyTickets";
import { useBugReport } from "@/features/tickets/context/BugReportContext";
import { SUPPORT_DOCS_URL } from "@/lib/documentationUrl";

const WorkflowVideos = lazyWithRetry(() => import("@/components/support/WorkflowVideos"), "WorkflowVideos");

const VideoLibrary = () => (
  <Suspense fallback={<p role="status">Loading video guides…</p>}>
    <WorkflowVideos />
  </Suspense>
);

const ContactLink = () => (
  <a href="#support-contact" className="inline-flex min-h-11 items-center gap-2 text-sm font-medium text-primary underline underline-offset-4">
    <Mail className="size-4" aria-hidden />
    Contact support
  </a>
);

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
  <Card id="support-contact" tabIndex={-1} className="scroll-mt-4">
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
                className="block wrap-anywhere text-sm text-primary underline"
              >
                nicholas.king@<wbr />columbiacloudworks.com
              </a>
            </div>
          </div>
        </div>
        {withBugReport && onReportIssue ? (
          <div className="pt-2 border-t">
            <p className="text-sm text-muted-foreground mb-3">
              Tell us what went wrong. You choose which attachments and diagnostics to include.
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
        Browse written instructions for scanning equipment, logging repairs and managing your shop.
      </CardDescription>
    </CardHeader>
    <CardContent>
      <Button variant="outline" asChild>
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
 * The video library and written guides are also available on public Support.
 */
export const DashboardSupport: React.FC = () => {
  const { openBugReport } = useBugReport();

  return (
    <Page maxWidth="7xl" padding="responsive">
      <div className="space-y-6">
        <PageHeader
          title="Support"
          actions={<ContactLink />}
          inlineActions
          description="Report issues, track your tickets or watch a task from start to finish."
        />

        <VideoLibrary />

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
    <div className="shop-info min-h-screen flex flex-col bg-background">
      <PageSEO title="Support" description="Browse shop guides, check service status or contact EquipQR support." path="/support" />
      <LandingHeader />
      <main id="main-content" tabIndex={-1} className="shop-wrap flex-1 pt-28 pb-16">
        <div className="space-y-8">
          <div>
            <p className="shop-eyebrow">EquipQR</p>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h1 data-route-heading="true" tabIndex={-1}>Support</h1>
              <ContactLink />
            </div>
          </div>
          <VideoLibrary />
          <div className="support-channels">
            <HelpCenterCard />
            <ContactSection />
          </div>
          <section>
            <h2 className="text-xl font-semibold">Trouble signing in?</h2>
            <p className="mt-2 max-w-prose leading-relaxed text-muted-foreground">
              Use the same Google account you used to join the shop. For an email login,{' '}
              <a href="/auth/reset-password" className="underline">request a password reset</a>.
              If you still can’t get in, email support with the message you see.
              Keep passwords, verification codes and invitation links private.
            </p>
          </section>

          <section className="flex flex-wrap items-center justify-between gap-4 border-t pt-6">
            <h2 className="text-lg font-semibold">Set up your first machine</h2>
            <Button asChild>
              <a href="/auth?tab=signup">Create a free account</a>
            </Button>
          </section>
        </div>
      </main>
      <LegalFooter contextAware={false} />
    </div>
  );
};

export default Support;
