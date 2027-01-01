import { VideoGuideLink } from '@/components/support/VideoGuideLink';
import React, { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { PageSEO } from '@/components/seo/PageSEO';
import { savePendingRedirect } from '@/utils/redirectValidation';
import { z } from 'zod';
import { useSession } from '@/hooks/useSession';
import { useAuth } from '@/hooks/useAuth';
import { supabase } from '@/integrations/supabase/client';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Building2, CheckCircle, XCircle, Clock } from 'lucide-react';
import { toast } from 'sonner';
import { logger } from '@/utils/logger';
import { persistDashboardOrganizationSelection } from '@/utils/organizationSelection';

interface InvitationData {
  id: string;
  email: string;
  role: 'admin' | 'member';
  status: string;
  organization_id: string;
  organization_name: string;
  inviter_name: string;
  message?: string;
  expires_at: string;
}

function isActiveInvitation(invitation: InvitationData | null): invitation is InvitationData {
  return invitation?.status === 'pending' && Date.parse(invitation.expires_at) > Date.now();
}

const acceptResponse = z.object({
  success: z.boolean(),
  error: z.string().nullish(),
  organization_id: z.string().nullish(),
  organization_name: z.string().nullish(),
});

const InvitationAccept = () => {
  const { token } = useParams<{ token: string }>();
  const { user } = useAuth();
  const [search] = useSearchParams();
  const identityKey = `${user?.id ?? 'guest'}:${token}:${search.get('organization') ?? ''}`;
  return (
    <>
      <PageSEO title="Organization invitation" noindex />
      {token === 'pending'
        ? <PendingInvitation key={identityKey} />
        : <Invitation key={identityKey} token={token} />}
    </>
  );
};

// The callback carries no invitation details. Metadata only narrows the lookup.
// RLS, the signed-in email and the usual token RPC still govern access.
function PendingInvitation() {
  const { user, isLoading } = useAuth();
  const email = user?.email?.trim().toLowerCase();
  const [params] = useSearchParams();
  const organizationId = z.string().uuid().safeParse(
    params.get('organization') ?? user?.user_metadata?.invited_organization_id
  ).data;
  const [token, setToken] = useState<string | null>(null); // Kept in memory only.
  const [lookupFailed, setLookupFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (isLoading) return;
    let cancelled = false;
    async function resume() {
      if (!email || !organizationId) return null;
      const { data, error } = await supabase.from('organization_invitations')
        .select('invitation_token')
        .eq('organization_id', organizationId)
        .eq('email', email)
        .eq('status', 'pending')
        .gt('expires_at', new Date().toISOString())
        .maybeSingle();
      if (error) throw error;
      return data?.invitation_token ?? null;
    }
    void resume().then(
      found => { if (!cancelled) setToken(found ?? ''); },
      () => { if (!cancelled) setLookupFailed(true); },
    );
    return () => { cancelled = true; };
  }, [email, organizationId, isLoading, attempt]);

  if (lookupFailed) {
    return (
      <main id="main-content" tabIndex={-1} className="grid min-h-screen place-items-center px-5">
        <div className="max-w-md space-y-4">
          <h1 className="text-2xl font-semibold">Couldn’t check your invitation</h1>
          <p role="alert">Check your connection and try again. Your invitation may still be available.</p>
          <Button onClick={() => { setLookupFailed(false); setAttempt(value => value + 1); }}>Try again</Button>
        </div>
      </main>
    );
  }

  if (isLoading || token === null) {
    return <main id="main-content" className="grid min-h-screen place-items-center"><p role="status">Finding your invitation…</p></main>;
  }
  if (!token) {
    return (
      <main id="main-content" tabIndex={-1} className="grid min-h-screen place-items-center px-5">
        <div className="max-w-md space-y-4">
          <h1 className="text-2xl font-semibold">Reopen your invitation</h1>
          <p>We could not find a pending invitation for this account. Open the original link and sign in with the invited email address.</p>
          <Button asChild><a href={user ? '/dashboard' : '/auth'}>{user ? 'Go to dashboard' : 'Sign in'}</a></Button>
        </div>
      </main>
    );
  }
  return <Invitation key={token} token={token} />;
}

function Invitation({ token }: { token: string | undefined }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { isLoading: sessionLoading, refreshSession } = useSession();
  const { user, signOut } = useAuth();
  const [invitation, setInvitation] = useState<InvitationData | null>(null);
  const [loading, setLoading] = useState(true);
  const [action, setAction] = useState<'accept' | 'decline' | 'switch' | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const fetchInvitation = async () => {
      if (!token) {
        setError('Invalid invitation link');
        setLoading(false);
        return;
      }

      try {
        // Use the secure function to fetch invitation details
        const { data: invitationData, error: invitationError } = await supabase
          .rpc('get_invitation_by_token_secure', {
            p_token: token
          });

        if (cancelled) return;
        if (invitationError) throw invitationError;

        // The lookup intentionally returns no record for expired, used or mismatched links.
        if (!invitationData?.length) return;

        const invitation = invitationData[0];
        
        setInvitation({
          id: invitation.id,
          email: invitation.email,
          role: invitation.role as 'admin' | 'member',
          status: invitation.status,
          organization_id: invitation.organization_id,
          organization_name: invitation.organization_name || 'Unknown Organization',
          inviter_name: invitation.invited_by_name || 'Unknown User',
          message: invitation.message,
          expires_at: invitation.expires_at
        });

      } catch {
        if (cancelled) return;
        setError('Unable to load the invitation. Check your connection and open the original link again.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void fetchInvitation();
    return () => { cancelled = true; };
  }, [token]);

  useEffect(() => {
    if (loading || sessionLoading || user || !isActiveInvitation(invitation)) return;

    // Keep the invitation secret and contact details out of the auth URL.
    const saved = savePendingRedirect(window.location.pathname + window.location.search);
    navigate('/auth?tab=signup', {
      replace: true,
      state: {
        invitation: {
          email: invitation.email,
          orgId: invitation.organization_id,
          orgName: invitation.organization_name,
          reopen: !saved,
        },
      },
    });
  }, [loading, sessionLoading, user, invitation, navigate]);

  async function switchAccounts() {
    if (action) return;
    setAction('switch');
    try {
      await signOut({ scope: 'local' });
      const saved = savePendingRedirect(window.location.pathname);
      if (!saved) toast.info('Reopen your invitation after signing in.');
      navigate('/auth', { replace: true });
    } catch {
      setError('Could not sign out. Check your connection and try again.');
      setAction(null);
    }
  }

  const handleAcceptInvitation = async () => {
    if (!invitation || !user || !token || action) return;

    setAction('accept');
    
    try {
      // Use the atomic function to accept the invitation
      const { data, error } = await supabase.rpc('accept_invitation_atomic', {
        p_invitation_token: token
      });

      if (error) throw error;

      const result = acceptResponse.parse(data);
      
      if (!result?.success) {
        if (result?.error === 'User is already a member of this organization') {
          // An inactive directory membership also occupies this unique key.
          // An invitation cannot override suspension or restore old privileges.
          const { data: member } = await supabase.from('organization_members')
            .select('status, access_source')
            .eq('organization_id', invitation.organization_id)
            .eq('user_id', user.id)
            .maybeSingle();
          if (member?.status === 'active') {
            setError('You already belong to this shop. Open your dashboard and select it from your organizations.');
          } else if (member?.access_source === 'google_workspace') {
            setError('Your Google Workspace membership is inactive. Ask the shop admin to confirm your directory access and import your account again.');
          } else {
            setError('This invitation could not activate your membership. Ask the shop admin to review your access.');
          }
          return;
        }
        toast.error(result?.error || 'Failed to accept invitation');
        return;
      }

      toast.success(`Welcome to ${result.organization_name ?? invitation.organization_name}!`);

      const invitedOrganizationId = result.organization_id ?? invitation.organization_id;

      if (invitedOrganizationId) {
        persistDashboardOrganizationSelection(invitedOrganizationId);
      }

      // The refresh validates the saved selection against fresh memberships.
      // A separate switch here would still see the pre-acceptance session.
      await refreshSession(true);
      queryClient.removeQueries({ queryKey: ['simple-organizations', user.id], exact: true });
      queryClient.removeQueries({ queryKey: ['my-invitations', user.id], exact: true });

      navigate('/dashboard', { replace: true });

    } catch (err: unknown) {
      logger.error('Error accepting invitation', err);
      toast.error(err instanceof Error ? err.message : 'Failed to accept invitation');
    } finally {
      setAction(null);
    }
  };

  const handleDeclineInvitation = async () => {
    if (!invitation || !user || !token || action) return;

    setAction('decline');
    try {
      const { error } = await supabase
        .from('organization_invitations')
        .update({ 
          status: 'declined',
          declined_at: new Date().toISOString()
        })
        .eq('invitation_token', token)
        .eq('status', 'pending')
        .select('id').single();

      if (error) throw error;

      toast.success('Invitation declined');
      navigate('/');

    } catch (err: unknown) {
      logger.error('Error declining invitation', err);
      toast.error('Failed to decline invitation');
    } finally {
      setAction(null);
    }
  };

  if (loading || sessionLoading) {
    return (
      <div role="main" id="main-content" tabIndex={-1} className="min-h-screen flex items-center justify-center bg-background p-4 [overflow-wrap:anywhere]">
        <Card className="w-full max-w-md rounded-lg border-t-4 border-t-primary">
          <CardContent className="p-6">
            <div className="flex items-center justify-center">
              <Clock className="h-8 w-8 animate-spin text-muted-foreground" />
            </div>
            <p className="text-center text-muted-foreground mt-4">Loading invitation...</p>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (error || !isActiveInvitation(invitation)) {
    return (
      <div role="main" id="main-content" tabIndex={-1} className="min-h-screen flex items-center justify-center bg-background p-4 [overflow-wrap:anywhere]">
        <Card className="w-full max-w-md rounded-lg border-t-4 border-t-primary">
          <CardHeader className="text-center">
            <XCircle className="h-12 w-12 text-destructive mx-auto mb-4" />
            <CardTitle as="h1">Can’t open invitation</CardTitle>
          </CardHeader>
          <CardContent className="text-center">
            <p className="text-muted-foreground mb-4">
              {error || 'Invitation not found. Check that you’re using the invited email address. If the link expired or was already used, ask the shop for a new one.'}
            </p>
            <VideoGuideLink article="account/accept-an-invitation">Watch how to join a shop</VideoGuideLink>
            {user && (
              <Button className="mb-3 w-full" disabled={action !== null} onClick={switchAccounts}>
                {action === 'switch' ? 'Signing out…' : 'Sign out and switch accounts'}
              </Button>
            )}
            <Button variant="outline" disabled={action !== null} onClick={() => navigate('/')}>
              {user ? 'Go to Dashboard' : 'Return home'}
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (!user) return null;

  return (
    <div role="main" id="main-content" tabIndex={-1} className="min-h-screen flex items-center justify-center bg-background p-4 [overflow-wrap:anywhere]">
      <Card className="w-full max-w-lg">
        <CardHeader className="text-center">
          <Building2 className="h-12 w-12 text-primary mx-auto mb-4" />
          <CardTitle as="h1" className="text-2xl">Organization Invitation</CardTitle>
          <VideoGuideLink article="account/accept-an-invitation" className="justify-center">Watch how to join a shop</VideoGuideLink>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="text-center">
            <h3 className="text-lg font-semibold mb-2">
              You're invited to join
            </h3>
            <p className="text-2xl font-bold text-primary mb-2">
              {invitation.organization_name}
            </p>
            <div className="flex items-center justify-center gap-2">
              <span className="text-muted-foreground">as a</span>
              <Badge variant="outline" className="capitalize">
                {invitation.role}
              </Badge>
            </div>
          </div>

          <div className="bg-muted/50 rounded-lg p-4">
            <p className="text-sm text-muted-foreground mb-1">Invited by</p>
            <p className="font-medium">{invitation.inviter_name}</p>
            {invitation.message && (
              <>
                <p className="text-sm text-muted-foreground mt-3 mb-1">Personal message</p>
                <p className="text-sm italic bg-background p-3 rounded border-l-4 border-primary">
                  "{invitation.message}"
                </p>
              </>
            )}
          </div>

          <div className="bg-info/10 rounded-lg p-4">
            <h4 className="font-semibold text-info mb-2">What you'll get access to:</h4>
            <ul className="text-sm text-info space-y-1">
              <li>• Equipment tracking and management</li>
              <li>• Work order creation and tracking</li>
              <li>• Team collaboration tools</li>
              <li>• QR code scanning for equipment</li>
            </ul>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row">
            <Button 
              onClick={handleAcceptInvitation}
              disabled={action !== null}
              className="flex-1"
            >
              {action === 'accept' ? (
                <>
                  <Clock className="h-4 w-4 mr-2 animate-spin" />
                  Accepting...
                </>
              ) : (
                <>
                  <CheckCircle className="h-4 w-4 mr-2" />
                  Accept Invitation
                </>
              )}
            </Button>
            <Button 
              variant="outline" 
              onClick={handleDeclineInvitation}
              disabled={action !== null}
            >
              {action === 'decline' ? 'Declining…' : 'Decline'}
            </Button>
          </div>

          <div className="text-center text-xs text-muted-foreground">
            This invitation will expire on {new Date(invitation.expires_at).toLocaleDateString()}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

export default InvitationAccept;
