import React from 'react';
import { CustomerAccountSummary } from './CustomerAccountSummary';
import { useCustomer } from '@/features/teams/hooks/useCustomerAccount';
import { QuickBooksCustomerMapping } from '@/features/teams/components/QuickBooksCustomerMapping';

interface CustomerAccountCardProps {
  customerId: string;
  teamId: string;
  teamName: string;
}

const CustomerAccountCard: React.FC<CustomerAccountCardProps> = ({
  customerId,
  teamId,
  teamName,
}) => {
  const { data: customer, isLoading, isError, refetch } = useCustomer(customerId);

  if (isLoading) return <p role="status">Loading customer…</p>;
  if (isError || !customer) return (
    <div role="alert" className="space-y-2 rounded-lg border p-4">
      <p>Customer details couldn’t load.</p>
      <button className="text-sm underline" onClick={() => void refetch()}>Retry loading customer</button>
    </div>
  );

  return (
    <CustomerAccountSummary customer={customer}>
      <QuickBooksCustomerMapping
        embedded
        teamId={teamId}
        teamName={teamName}
        customerId={customerId}
      />
    </CustomerAccountSummary>
  );
};

export default CustomerAccountCard;
