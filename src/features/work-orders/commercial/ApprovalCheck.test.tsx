import { describe, expect, it, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import { render, screen } from '@vitest-harness/utils/test-utils';
import { ApprovalCheck } from './ApprovalCheck';
import { approvalSchema, compareCharges } from './approval';
import { quoteLine } from './pricing';

const filter = { description: 'Oil filter', quantity: 1, cents: 8000 };
const substitute = { ...filter, description: 'Air filter' };
const approval = approvalSchema.parse({
  key: 'snapshot', state: 'review', reason: 'lines', revision: 1, total: 8000, proposedCents: 8000,
  lines: [filter], latestRevision: 2, latestState: 'declined',
});

describe('repair approval', () => {
  it('cancels exact occurrences before comparing repeated part names', () => {
    const pair = { ...filter, quantity: 2 };
    const repriced = { ...pair, cents: 8800 };
    expect(compareCharges([pair, filter, filter], [
      { ...filter, description: '  OIL    FILTER ' }, repriced, substitute,
    ])).toEqual({ changed: [{ before: pair, after: repriced }], removed: [filter], added: [substitute] });
  });

  it('carries a saved charge id through the estimate draft', () => {
    expect(quoteLine({ sourceId: 'saved', description: 'Oil filter', quantity: '1', price: '80' }))
      .toEqual({ ...filter, sourceId: 'saved' });
  });

  it('explains a same-price swap and keeps the last signed revision after a decline', () => {
    render(<ApprovalCheck approval={approval} charges={[substitute]} busy={false} />);
    expect(screen.getByText(/Signed revision 1/)).toBeInTheDocument();
    expect(screen.getByText(/Estimate 2 is declined/)).toBeInTheDocument();
    expect(screen.getByText(/Removed Oil filter/)).toBeInTheDocument();
    expect(screen.getByText(/Added Air filter/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Record approval evidence' })).not.toBeInTheDocument();
  });

  it('requires deliberate evidence and never synthesizes a signature', async () => {
    const user = userEvent.setup();
    const onResolve = vi.fn();
    render(<ApprovalCheck approval={approval} charges={[substitute]} busy={false} onResolve={onResolve} />);
    await user.click(screen.getByRole('button', { name: 'Record approval evidence' }));
    const save = screen.getByRole('button', { name: 'Save approval evidence' });
    const field = screen.getByRole('textbox');
    await user.type(field, '     ');
    expect(save).toBeDisabled();
    await user.type(field, 'Customer email dated 12/28');
    await user.click(save);
    expect(onResolve).toHaveBeenCalledWith('Customer email dated 12/28');
  });
});
