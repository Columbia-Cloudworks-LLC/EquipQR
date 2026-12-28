import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ExternalLink, MapPin } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { useSettings } from '@/contexts/useSettings';
import PersonalizationSettings from '@/components/settings/PersonalizationSettings';
import ProfileSettings from '@/components/settings/ProfileSettings';
import { EmailPrivacySettings } from '@/components/settings/EmailPrivacySettings';
import { SensitivePrivacySettings } from '@/components/settings/SensitivePrivacySettings';
import { TelemetryConsentSettings } from '@/components/settings/TelemetryConsentSettings';
import { SecurityStatus } from '@/components/security/SecurityStatus';
import { SessionStatus } from '@/components/session/SessionStatus';
import NotificationSettings from '@/components/settings/NotificationSettings';
import MFASettings from '@/components/settings/MFASettings';
import { accountSection } from '@/components/settings/settingsRoutes';
import { isMFAEnabled } from '@/lib/flags';
import { useAppToast } from '@/hooks/useAppToast';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { useUser } from '@/contexts/useUser';
import { useOrganization } from '@/contexts/OrganizationContext';
import Page from '@/components/layout/Page';
import DeleteAccountDialog from '@/components/settings/DeleteAccountDialog';

const sections = {
  profile: ['Profile & display', 'Update your identity and choose how EquipQR looks to you.'],
  security: ['Sign-in & security', 'Review your sign-in protection and current session.'],
  notifications: ['Notifications', 'Choose which work order changes you hear about for each team.'],
  privacy: ['Personal privacy', 'Manage email visibility, QR scan location and optional analytics.'],
};

function AccountActions() {
  const { resetSettings } = useSettings();
  const appToast = useAppToast();
  const [deleting, setDeleting] = useState(false);

  return (
    <section className="settings-card divide-y" id="danger-zone">
      <div className="flex flex-wrap items-center justify-between gap-4 p-5">
        <div>
          <h2 className="font-semibold">Reset date and time preferences</h2>
          <p className="text-sm text-muted-foreground">Restore the browser time zone and default date format.</p>
        </div>
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button variant="outline" size="sm">
              Reset
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Reset date and time preferences?</AlertDialogTitle>
              <AlertDialogDescription>
                Use the browser time zone and MM/DD/YYYY date format. Your sidebar color and other settings stay the same.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                onClick={() => {
                  resetSettings();
                  appToast.success({ description: 'Time zone and date format reset' });
                }}
              >
                Reset date and time
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-4 p-5">
        <div className="max-w-md">
          <h2 className="font-semibold">Delete account</h2>
          <p className="text-sm text-muted-foreground">
            Permanently delete your EquipQR login and personal data. Your work history stays with each
            organization.
          </p>
        </div>
        <Button variant="outline" size="sm" className="text-destructive" onClick={() => setDeleting(true)}>
          Delete account
        </Button>
      </div>
      <DeleteAccountDialog open={deleting} onOpenChange={setDeleting} />
    </section>
  );
}

function Profile() {
  const { currentUser } = useUser();
  const { hash } = useLocation();
  useEffect(() => {
    if (hash === '#personalization' || hash === '#danger-zone') {
      const frame = requestAnimationFrame(() => document.getElementById(hash.slice(1))?.scrollIntoView?.());
      return () => cancelAnimationFrame(frame);
    }
  }, [hash]);

  return (
    <>
      <section id="profile" className="settings-card space-y-5 p-5 sm:p-6">
        <div>
          <h2 className="text-lg font-semibold">{currentUser?.name || 'Profile'}</h2>
          <p className="text-sm text-muted-foreground">{currentUser?.email}</p>
        </div>
        <ProfileSettings key={currentUser?.id} />
      </section>
      <section id="personalization" className="settings-card scroll-mt-4 space-y-4 p-5 sm:p-6">
        <h2 className="text-lg font-semibold">Personalization</h2>
        <PersonalizationSettings />
      </section>
      <AccountActions />
    </>
  );
}

function PersonalPrivacy() {
  const { user } = useAuth();
  const { currentOrganization: org } = useOrganization();
  const { data, isError, refetch } = useQuery({
    queryKey: ['profile', user?.id, 'settings-privacy'],
    queryFn: async () => {
      if (!user) throw new Error('Sign in to see your preferences.');
      const { data: profile, error } = await supabase
        .from('profiles')
        .select('email_private, limit_sensitive_pi')
        .eq('id', user.id)
        .single();
      if (error) throw error;
      return profile;
    },
    enabled: !!user,
  });

  return (
    <section id="privacy" className="space-y-5">
      <div className="settings-card space-y-4 p-4 sm:p-6">
        <h2 className="font-semibold">Across your organizations</h2>
        {isError ? (
          <div role="alert">
            Could not load your preferences.{' '}
            <Button variant="outline" onClick={() => refetch()}>
              Retry
            </Button>
          </div>
        ) : !data ? (
          <p role="status">Loading preferences…</p>
        ) : (
          <>
            <EmailPrivacySettings
              key={'email-' + data.email_private}
              currentEmailPrivate={data.email_private === true}
              onUpdate={() => refetch()}
            />
            <SensitivePrivacySettings
              key={'gps-' + data.limit_sensitive_pi}
              currentLimitSensitivePi={data.limit_sensitive_pi === true}
              onUpdate={() => refetch()}
            />
            <p role="status" className="flex gap-2 text-sm text-muted-foreground">
              <MapPin size={18} className="shrink-0" aria-hidden />
              {data.limit_sensitive_pi
                ? 'Your personal choice blocks GPS collection for your QR scans in every shop.'
                : !org
                  ? 'GPS collection also requires an organization setting and device permission.'
                  : org.scanLocationCollectionEnabled
                    ? org.name + ' allows scan locations. Your device must also grant permission.'
                    : org.name + ' has turned off QR scan location collection.'}
            </p>
          </>
        )}
      </div>
      <TelemetryConsentSettings />
      <div className="settings-card space-y-3 p-4 sm:p-6">
        <h2 className="font-semibold">Your privacy rights</h2>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" asChild>
            <Link to="/privacy-request">Submit Privacy Request</Link>
          </Button>
          <Button variant="ghost" size="sm" asChild>
            <Link to="/privacy-policy">
              <ExternalLink size={15} aria-hidden />
              View Privacy Policy
            </Link>
          </Button>
        </div>
      </div>
    </section>
  );
}

export default function Settings() {
  const { hash } = useLocation();
  const section = accountSection(hash);
  const [title, description] = sections[section];
  useDocumentTitle(title);
  return (
      <Page maxWidth="4xl" padding="responsive" className="space-y-5">
        <div>
          <span className="settings-eyebrow text-muted-foreground">My account</span>
          <h1 data-route-heading="true" tabIndex={-1} className="text-2xl font-bold sm:text-3xl">{title}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{description}</p>
        </div>
        {section === 'profile' && <Profile />}
        {section === 'privacy' && <PersonalPrivacy />}
        {section === 'notifications' && (
          <section id="notifications">
            <NotificationSettings />
          </section>
        )}
        {section === 'security' && (
          <section id="security" className="space-y-4">
            <div className="settings-card space-y-2 p-5">
              <h2 className="font-semibold">Password</h2>
              <p className="text-sm text-muted-foreground">Use your account email to request a password reset link.</p>
              <Button asChild variant="outline"><Link to="/auth/reset-password">Reset password</Link></Button>
            </div>
            {isMFAEnabled() && <MFASettings />}
            <SessionStatus />
            <SecurityStatus />
          </section>
        )}
      </Page>
  );
}
