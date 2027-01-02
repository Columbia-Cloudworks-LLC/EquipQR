import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { createPreventativeMaintenanceFixture, createWorkOrderFixture } from '../utils/createWorkOrderFixture';
import { WorkOrderPMManagementDialog } from './WorkOrderPMManagementDialog';

vi.mock('./WorkOrderPMChecklist', () => ({
  WorkOrderPMChecklist: () => <p>Choose template</p>,
}));

function setup(loaded = true, onRetry = vi.fn()) {
  const onSave = vi.fn().mockResolvedValue(undefined);
  const workOrder = createWorkOrderFixture({ has_pm: true });
  render(
    <WorkOrderPMManagementDialog
      open
      onClose={vi.fn()}
      workOrder={workOrder}
      equipmentId={workOrder.equipment_id}
      pmData={loaded ? createPreventativeMaintenanceFixture({ template_id: null, checklist_data: [{ condition: 0 }, { condition: 2 }, { condition: null }] }) : null}
      onRetry={onRetry}
      onSave={onSave}
    />,
  );
  return onSave;
}

describe('PM checklist without a linked template', () => {
  it('keeps recorded work until the user explicitly chooses removal', () => {
    const onSave = setup();
    expect(screen.getByText(/deletes its answers/)).toBeVisible();
    expect(screen.getByRole('radio', { name: 'Keep this checklist' })).toBeChecked();
    expect(screen.getByRole('button', { name: 'Save PM Changes' })).toBeDisabled();
    fireEvent.click(screen.getByLabelText('Choose a replacement template'));
    expect(screen.getByText('Choose template')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Save PM Changes' })).toBeDisabled();
    fireEvent.click(screen.getByLabelText('Remove this checklist'));
    expect(screen.getByRole('alert')).toHaveTextContent('2 saved answers');
    expect(onSave).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Remove checklist' }));
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ hasPM: false, pmTemplateId: null }), true, expect.any(String));
  });

  it('prevents edits when the existing checklist did not load', () => {
    const retry = vi.fn();
    setup(false, retry);
    expect(screen.getByRole('status')).toHaveTextContent('Could not load');
    expect(screen.getByRole('button', { name: 'Save PM Changes' })).toBeDisabled();
    expect(screen.queryByLabelText('Remove this checklist')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(retry).toHaveBeenCalledOnce();
  });
});
