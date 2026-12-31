import React from 'react';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useFormatTimestamp } from '@/hooks/useFormatTimestamp';
import type { InventoryTransaction } from '@/features/inventory/types/inventory';

function TransactionNote({ note }: { note: string }) {
  // Receipt imports append their source row ID after the paper reference.
  const reference = /\s*\/\s*([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})\s*$/i.exec(note);
  if (!reference) return <p className="mt-1 break-words text-sm">{note}</p>;
  const id = reference[1];
  return (
    <>
      <p className="mt-1 break-words text-sm font-medium">{note.slice(0, reference.index)}</p>
      <details className="mt-1 text-xs text-muted-foreground">
        <summary className="w-fit cursor-pointer py-1">Record reference</summary>
        <code className="break-all">{id}</code>
        <Button type="button" size="sm" variant="ghost" onClick={async () => {
          try {
            await navigator.clipboard.writeText(id);
            toast.success('Reference copied');
          } catch {
            toast.error('Select the reference and copy it manually.');
          }
        }}>Copy reference</Button>
      </details>
    </>
  );
}

interface InventoryItemTransactionsTabProps {
  transactions: InventoryTransaction[];
}

const InventoryItemTransactionsTab: React.FC<InventoryItemTransactionsTabProps> = ({
  transactions,
}) => {
  const { formatDateTime } = useFormatTimestamp();

  return (
    <Card>
      <CardHeader>
        <CardTitle>Transaction History</CardTitle>
      </CardHeader>
      <CardContent>
        {transactions.length === 0 ? (
          <p className="text-muted-foreground text-center py-8">No transactions yet</p>
        ) : (
          <div className="space-y-4">
            {transactions.map((transaction) => (
              <div
                key={transaction.id}
                className="flex items-start justify-between gap-3 py-3 border-b last:border-b-0"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 mb-1">
                    <Badge variant="outline" className="capitalize">{transaction.transaction_type.replaceAll('_', ' ')}</Badge>
                    <span className="font-medium">
                      {transaction.change_amount > 0 ? '+' : ''}
                      {transaction.change_amount}
                    </span>
                  </div>
                  <p className="text-sm text-muted-foreground">
                    {transaction.previous_quantity} -&gt; {transaction.new_quantity}
                  </p>
                  {transaction.notes && (
                    <TransactionNote note={transaction.notes} />
                  )}
                  <p className="text-xs text-muted-foreground mt-1">
                    {transaction.userName || 'Unknown'} •{' '}
                    {formatDateTime(transaction.created_at)}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
};

export default InventoryItemTransactionsTab;