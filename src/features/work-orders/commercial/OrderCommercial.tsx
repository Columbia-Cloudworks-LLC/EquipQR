import { useState } from 'react';
import { FileSignature, RotateCcw } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { useOrganization } from '@/contexts/OrganizationContext';
import { isOrgAdminRole } from '@/features/teams/utils/teamAccessScope';
import { useRepairs, type Change } from './api';
import { ApprovalCheck } from './ApprovalCheck';
import { money } from './pricing';
import { QuoteDetails, QuoteStatus } from './QuoteDetails';
import { EstimateDraft, ShareEstimate } from './EstimateDraft';
import { AddCore, CoreRows } from './Cores';
import type { WorkOrderCost } from '../types/workOrderCosts';

interface OrderProps {
  ticket: string;
  title?: string;
  costs: WorkOrderCost[];
}

export function OrderCommercial(props: OrderProps) {
  const { currentOrganization: org } = useOrganization();
  if (!org || !isOrgAdminRole(org.userRole) || !/^[\da-f-]{36}$/i.test(props.ticket)) return null;
  return <OrderTools key={org.id + props.ticket} org={org.id} {...props} />;
}

function OrderTools({ org, ticket, title, costs }: OrderProps & { org: string }) {
  const costVersion = costs.map(row => row.id + '/' + row.updated_at).sort().join(',');
  const { query, mutation } = useRepairs(org, ticket, costVersion);
  const [dialog, setDialog] = useState<'estimate' | 'core' | 'share'>();
  const [confirm, setConfirm] = useState<number>();
  const close = () => { setDialog(undefined); mutation.reset(); };
  const data = query.data;
  if (!data) {
    return query.isError ? (
      <Button variant="link" onClick={() => void query.refetch()}>Retry estimates and core charges</Button>
    ) : null;
  }
  const { estimates, cores, locked, approval } = data;
  const latest = estimates[0];
  const approved = estimates.find(estimate => estimate.state === 'approved');
  const busy = mutation.isPending;
  const change = (input: Change) => mutation.mutate(input, {
    onError: () => toast.error('Could not save. Check your connection and the latest work order details.'),
    onSuccess: result => {
      setConfirm(undefined);
      if (result.token) setDialog('share');
      else {
        close();
        toast.success(input.action === 'resolve_scope' ? 'Approval evidence saved'
          : input.action === 'core' ? 'Core updated' : 'Estimate withdrawn');
      }
    },
  });
  return (
    <section aria-label="Estimates and core charges" className="mt-4 space-y-3 border-t pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">Estimates and core charges</h3>
        <div className="flex flex-wrap gap-2">
          {!locked && latest?.state !== 'pending' && (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => setDialog('estimate')}>
              <FileSignature className="size-4" />{latest ? 'Revise estimate' : 'New estimate'}
            </Button>
          )}
          <Button size="sm" variant="outline" disabled={busy} onClick={() => setDialog('core')}>
            <RotateCcw className="size-4" />Track core
          </Button>
        </div>
      </div>
      {approved && !approval && (
        <p className="rounded-md bg-muted p-3 text-sm">
          Approved scope · Revision {approved.revision} · <strong>{money(approved.total)}</strong> · {approved.signer}
        </p>
      )}
      {approval && (
        <ApprovalCheck key={approval.key} approval={approval} signer={approved?.signer} busy={busy || query.isFetching}
          canRevise={!locked && latest?.state !== 'pending'}
          charges={costs.map(row => ({ description: row.description, quantity: row.quantity, cents: row.unit_price_cents }))}
          onResolve={evidence => change({ action: 'resolve_scope', params: { key: approval.key, evidence } })} />
      )}
      {estimates.map(estimate => (
        <details key={estimate.revision} className="rounded-md border p-3">
          <summary className="cursor-pointer text-sm font-medium">
            Estimate {estimate.revision} · {money(estimate.total)}{' '}<QuoteStatus estimate={estimate} />
          </summary>
          <div className="mt-3 space-y-3">
            <QuoteDetails estimate={estimate} />
            {estimate.state === 'pending' && (
              confirm === estimate.revision ? (
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span>This will disable the customer link.</span>
                  <Button variant="destructive" size="sm" disabled={busy} onClick={() => change({
                    action: 'withdraw', params: { revision: estimate.revision },
                  })}>Confirm withdrawal</Button>
                  <Button variant="ghost" size="sm" onClick={() => setConfirm(undefined)}>Cancel</Button>
                </div>
              ) : <Button size="sm" variant="outline" onClick={() => setConfirm(estimate.revision)}>Withdraw estimate</Button>
            )}
          </div>
        </details>
      ))}
      {cores.length > 0 && <CoreRows cores={cores} busy={busy} advance={change} />}
      {dialog === 'estimate' && <EstimateDraft costs={costs} previous={latest} busy={busy} onClose={close}
        onIssue={params => change({ action: 'issue', params })} />}
      {dialog === 'share' && mutation.data?.token && <ShareEstimate token={mutation.data.token} close={close} />}
      {dialog === 'core' && <AddCore title={title} parts={costs.filter(c => c.inventory_item_id).map(c => c.description)}
        busy={busy} onSave={change} onClose={close} />}
    </section>
  );
}
