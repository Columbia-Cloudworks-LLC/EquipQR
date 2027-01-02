import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@vitest-harness/utils/test-utils';
import type { WorkOrderCardProps } from './WorkOrderCard';
import { createWorkOrderFixture } from '../utils/createWorkOrderFixture';
import { WorkOrderQueue } from './WorkOrderQueue';

vi.mock('@/hooks/useFormatTimestamp', () => ({
  useFormatTimestamp: () => ({ formatDate: () => 'Today', formatDateTime: () => 'Today 2pm' }),
}));

vi.mock('./WorkOrderCard', () => ({
  default: ({ workOrder, canDelete, onDeleteClick }: WorkOrderCardProps) => (
    <>
      <h3>{workOrder.title}</h3>
      {canDelete && <button onClick={() => onDeleteClick?.(workOrder)}>Delete order</button>}
    </>
  ),
}));

const first = createWorkOrderFixture({ id: 'one', title: 'First job', equipment_id: 'machine-1' });
const second = createWorkOrderFixture({ id: 'two', title: 'Second job', equipment_id: 'machine-2' });

describe('WorkOrderQueue', () => {
  it('keeps a single inspector and follows the selected job through action and route links', async () => {
    const user = userEvent.setup();
    const onDeleteClick = vi.fn();
    render(
      <WorkOrderQueue workOrders={[first, second]} canDelete onDeleteClick={onDeleteClick} />,
    );
    const panel = within(screen.getByRole('complementary', { name: 'Selected work order' }));
    expect(panel.getByRole('heading')).toHaveTextContent('First job');
    const row = screen.getByRole('button', { name: /second job/i });
    await user.click(row);
    expect(row).toHaveAttribute('aria-pressed', 'true');
    expect(panel.getByRole('heading')).toHaveTextContent('Second job');
    expect(panel.getByRole('link', { name: 'Equipment record' })).toHaveAttribute('href', '/dashboard/equipment/machine-2');
    expect(panel.getByRole('link', { name: 'Open work order' })).toHaveAttribute('href', '/dashboard/work-orders/two');
    await user.click(panel.getByRole('button', { name: 'Delete order' }));
    expect(onDeleteClick).toHaveBeenCalledWith(second);
  });

  it('drops unavailable selections after filtering and respects read-only access', async () => {
    const user = userEvent.setup();
    const view = render(<WorkOrderQueue workOrders={[first, second]} />);
    await user.click(screen.getByRole('button', { name: /second job/i }));
    view.rerender(<WorkOrderQueue workOrders={[first]} />);
    expect(screen.getByRole('heading')).toHaveTextContent('First job');
    expect(screen.queryByText('Second job')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete order' })).not.toBeInTheDocument();
  });
});
