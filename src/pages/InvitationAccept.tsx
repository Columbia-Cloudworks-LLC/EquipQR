import React, { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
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
  return (
    <>
      <PageSEO title="Organization invitation" noindex />
      <Invitation key={token} token={token} />
    </>
  );
};

function Invitation({ token }: { token: string | undefined }) {
  const navigate = useNavigate();
  const { isLoading: sessionLoading, refreshSession, switchOrganization } = useSession();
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
        toast.error(result?.error || 'Failed to accept invitation');
        return;
      }

      toast.success(`Welcome to ${result.organization_name ?? invitation.organization_name}!`);

      const invitedOrganizationId = result.organization_id ?? invitation.organization_id;

      if (invitedOrganizationId) {
        persistDashboardOrganizationSelection(invitedOrganizationId);
      }

      await refreshSession(true);

      if (invitedOrganizationId) {
        try {
          await switchOrganization(invitedOrganizationId);
        } catch (switchError) {
          logger.warn('Could not switch session to invited organization after accept', switchError);
        }
      }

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
        <Card className="w-full max-w-md">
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
        <Card className="w-full max-w-md">
          <CardHeader className="text-center">
            <XCircle className="h-12 w-12 text-destructive mx-auto mb-4" />
            <CardTitle as="h1">Can’t open invitation</CardTitle>
          </CardHeader>
          <CardContent className="text-center">
            <p className="text-muted-foreground mb-4">
              {error || 'Invitation not found. Check that you’re using the invited email address. If the link expired or was already used, ask the shop for a new one.'}
            </p>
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
