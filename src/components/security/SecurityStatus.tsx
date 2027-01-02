import { Button } from '@/components/ui/button';
import { useOrganizationSecurity } from '@/features/organization/hooks/useOrganizationSecurity';

export const SecurityStatus = () => {
  const { membership, currentOrganization, userId } = useOrganizationSecurity();
  if (!currentOrganization || !userId) return null;
  const support = currentOrganization.isSupportAccess;
  const message = support ? 'You have temporary support access.'
    : membership.isFetching ? 'Checking your membership…'
    : membership.isError ? 'Could not check your membership. Check your connection and try again.'
    : membership.data ? 'Your membership is active.'
    : 'No active membership was found. Contact an organization administrator.';

  return (
    <section className="space-y-2 rounded-lg border p-4">
      <h3 className="break-words text-sm font-medium">Access to {currentOrganization.name}</h3>
      <p role="status" className="text-sm text-muted-foreground">{message}</p>
      {!support && (
        <Button type="button" variant="outline" size="sm" disabled={membership.isFetching}
          onClick={() => void membership.refetch()}>
          Check membership
        </Button>
      )}
    </section>
  );
};
