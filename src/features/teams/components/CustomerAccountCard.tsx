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
  const { data: customer, isLoading } = useCustomer(customerId);

  if (isLoading || !customer) return null;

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
