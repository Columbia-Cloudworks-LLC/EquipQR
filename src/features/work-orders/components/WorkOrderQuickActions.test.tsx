import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import { render, screen } from '@vitest-harness/utils/test-utils';
import { WorkOrderQuickActions } from './WorkOrderQuickActions';

vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({ user: { id: 'technician' } }),
}));

vi.mock('@/contexts/OrganizationContext', () => ({
  useOrganization: () => ({ currentOrganization: { userRole: 'member' } }),
}));

vi.mock('@/features/teams/hooks/useTeamMembership', () => ({
  useTeamMembership: () => ({ teamMemberships: [{ teamId: 'team-1', role: 'technician' }] }),
}));

vi.mock('@/hooks/useQuickBooksAccess', () => ({
  useQuickBooksAccess: () => ({ data: false }),
}));

vi.mock('@/lib/flags', () => ({
  isQuickBooksEnabled: () => false,
}));

vi.mock('./QuickBooksExportButton', () => ({
  QuickBooksExportButton: () => <div>QB export</div>,
}));

describe('WorkOrderQuickActions', () => {
  const baseProps = {
    workOrderId: 'wo-1',
    workOrderStatus: 'in_progress' as const,
    equipmentTeamId: 'team-1',
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it.each(['completed', 'cancelled'] as const)('keeps reports but hides Add Note on %s jobs', async status => {
    const user = userEvent.setup({ delay: null });
    render(<WorkOrderQuickActions {...baseProps} workOrderStatus={status} />);
    await user.click(screen.getByRole('button', { name: 'Quick actions' }));

    expect(screen.queryByRole('menuitem', { name: 'Add Note' })).not.toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Service Report PDF' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Print Field Worksheet' })).not.toBeInTheDocument();
  });

  it('hides Add Note on another team’s job unless the user created it', async () => {
    const user = userEvent.setup({ delay: null });
    const props = { ...baseProps, equipmentTeamId: 'other-team' };
    const { rerender } = render(<WorkOrderQuickActions {...props} />);
    await user.click(screen.getByRole('button', { name: 'Quick actions' }));
    expect(screen.queryByRole('menuitem', { name: 'Add Note' })).not.toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Print Field Worksheet' })).toBeInTheDocument();
    rerender(<WorkOrderQuickActions {...props} createdBy="technician" />);
    expect(screen.getByRole('menuitem', { name: 'Add Note' })).toBeInTheDocument();
  });

  it('shows delete menu item when admin can delete', async () => {
    const onDeleteClick = vi.fn();
    const user = userEvent.setup({ delay: null });
    render(
      <WorkOrderQuickActions
        {...baseProps}
        workOrderStatus="cancelled"
        identity={{ title: 'Repair pump', equipmentName: 'Excavator', status: 'cancelled' }}
        canDelete
        onDeleteClick={onDeleteClick}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Quick actions' }));

    const menu = screen.getByRole('menu');
    const deleteItem = screen.getByRole('menuitem', { name: /delete work order/i });

    expect(menu).toHaveTextContent('Repair pump');
    expect(menu).toHaveTextContent('Excavator · Cancelled');
    expect(menu.lastElementChild).toBe(deleteItem);
    expect(deleteItem.previousElementSibling).toHaveAttribute('role', 'separator');

    await user.click(deleteItem);

    expect(onDeleteClick).toHaveBeenCalledTimes(1);
  });

  it('hides delete menu item when canDelete is false', async () => {
    const user = userEvent.setup({ delay: null });
    render(<WorkOrderQuickActions {...baseProps} />);

    await user.click(screen.getByRole('button', { name: 'Quick actions' }));

    expect(screen.getByRole('menuitem', { name: 'Add Note' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: /delete work order/i })).not.toBeInTheDocument();
  });
});
