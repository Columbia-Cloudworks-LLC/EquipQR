import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { UserRoundCheck } from 'lucide-react';
import { toast } from 'sonner';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useBrowserOnline } from '@/hooks/useBrowserOnline';
import { supabase } from '@/integrations/supabase/client';
import { displayTime } from './servicePassport';

const request = z.object({
  id: z.string(), email: z.string(), requestedAt: z.string(), role: z.enum(['viewer', 'requestor']),
  equipmentId: z.string(), machine: z.string(), teamId: z.string().nullable(),
  team: z.string().nullable(), blocked: z.string().nullable(),
});
type Request = z.infer<typeof request>;
type Decision = { item: Request; action: 'approve' | 'decline' };
const roles = { viewer: 'Viewer', requestor: 'Requestor' };

export function AccessRequests({ org, equipment }: { org: string; equipment?: string }) {
  const [decision, setDecision] = useState<Decision>();
  const [busy, setBusy] = useState(false);
  const online = useBrowserOnline();
  const client = useQueryClient();
  const query = useQuery({
    queryKey: ['equipment-access', org, equipment],
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase.rpc('review_equipment_access', {
        p_org: org, p_equipment: equipment,
      }).abortSignal(signal);
      if (error) throw error;
      return z.array(request).parse(data);
    },
    enabled: online, gcTime: 0, retry: false,
  });

  if (!online) return null;
  if (query.isError) return (
    <div className="flex flex-wrap items-center gap-2 text-sm" role="alert">
      Could not load QR access requests.
      <Button size="sm" variant="outline" onClick={() => void query.refetch()}>Retry</Button>
    </div>
  );
  if (!query.data?.length) return null;

  async function decide({ item, action }: Decision) {
    if (busy) return;
    setBusy(true);
    try {
      const { error } = await supabase.rpc('review_equipment_access', {
        p_org: org, p_equipment: item.equipmentId, p_request: item.id, p_action: action,
        p_team: item.teamId ?? undefined,
      });
      if (error) throw error;
      toast.success(action === 'approve' ? roles[item.role] + ' access approved' : 'Request declined');
      if (action === 'approve') {
        for (const key of [['organization-members', org], ['organization', org], ['team', item.teamId], ['teams', org]]) {
          void client.invalidateQueries({ queryKey: key });
        }
      }
    } catch {
      toast.error('Could not review this request. Check the current team and membership, then try again.');
    } finally {
      setDecision(undefined);
      await client.invalidateQueries({ queryKey: ['equipment-access', org] });
      setBusy(false);
    }
  }

  const approval = decision?.action === 'approve';
  return (
    <section className="space-y-3 border bg-card p-4" aria-label="QR access requests">
      <h2 className="flex items-center gap-2 font-semibold"><UserRoundCheck className="size-5" />QR access requests</h2>
      <ul className="divide-y">
        {query.data.map(item => (
          <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
            <div className="min-w-0 space-y-1 break-words">
              <p className="font-medium">{item.email}</p>
              <p>{roles[item.role]} · {equipment ? item.machine : (
                <Link className="underline" to={'/dashboard/equipment/' + item.equipmentId}>{item.machine}</Link>
              )}{item.team && ' · ' + item.team}</p>
              <time className="text-xs text-muted-foreground" dateTime={item.requestedAt}>{displayTime(item.requestedAt)}</time>
              {item.blocked && <p className="text-muted-foreground">{item.blocked}</p>}
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" disabled={busy} onClick={() => setDecision({ item, action: 'decline' })}>Decline</Button>
              <Button disabled={busy || !!item.blocked || !item.teamId} onClick={() => setDecision({ item, action: 'approve' })}>
                Review access
              </Button>
            </div>
          </li>
        ))}
      </ul>
      <Dialog open={!!decision} onOpenChange={open => { if (!open && !busy) setDecision(undefined); }}>
        {decision && <DialogContent className="break-words">
          <DialogHeader>
            <DialogTitle>{approval ? 'Approve ' + roles[decision.item.role] + ' access?' : 'Decline this request?'}</DialogTitle>
            <DialogDescription>{decision.item.email} requested access from {decision.item.machine}.</DialogDescription>
          </DialogHeader>
          {approval ? (
            <p className="text-sm">Verify this person belongs on <strong>{decision.item.team}</strong>.
              They can view service records for <strong>every machine on this team</strong>
              {decision.item.role === 'requestor' ? ' and request service.' : '. They cannot request service.'}</p>
          ) : <p className="text-sm">Existing team roles will stay the same.</p>}
          <DialogFooter className="gap-2">
            <Button variant="outline" disabled={busy} onClick={() => setDecision(undefined)}>Cancel</Button>
            <Button disabled={busy} variant={approval ? 'default' : 'destructive'} onClick={() => void decide(decision)}>
              {busy ? 'Saving…' : approval ? 'Approve access' : 'Decline request'}
            </Button>
          </DialogFooter>
        </DialogContent>}
      </Dialog>
    </section>
  );
}
