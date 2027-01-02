import { mockFilePreview } from '@vitest-harness/utils/mockFilePreview';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import WorkOrderForm from './WorkOrderForm';
import type { WorkOrderFormData } from '@/features/work-orders/hooks/useWorkOrderForm';
import { serviceDateInputValue, todayServiceDate } from '@/features/work-orders/utils/serviceDate';

vi.mock('@/features/work-orders/hooks/useCanViewWorkOrderCosts', () => ({
  useCanViewWorkOrderCostsForWorkOrder: () => true,
}));

const mocks = vi.hoisted(() => ({
  memberCount: 2,
  submitForm: vi.fn(),
  submissionProps: { current: null as null | Record<string, unknown> },
  canManageOrganization: vi.fn(() => true),
  quickBooksEnabled: vi.fn(() => true),
  loadingTemplate: false,
  template: {
    template_data: [
      { id: 'a', title: 'Oil', section: 'Engine', required: true, condition: null },
      { id: 'b', title: 'Belts', section: 'Engine', required: false, condition: null },
    ],
  },
}));

vi.mock('@/contexts/OrganizationContext', () => ({
  useOrganization: () => ({ currentOrganization: { id: 'org-1', userRole: 'owner', userStatus: 'active', memberCount: mocks.memberCount } }),
}));

vi.mock('@/hooks/useSession', () => ({
  useSession: () => ({ getUserTeamIds: () => [] }),
}));

vi.mock('@/hooks/usePermissions', () => ({
  usePermissions: () => ({ canManageOrganization: mocks.canManageOrganization }),
}));

vi.mock('@/hooks/useUnifiedPermissions', () => ({
  useUnifiedPermissions: () => ({
    context: { userId: 'owner', organizationId: 'org-1' },
    equipment: { canCreateForTeam: () => false },
    workOrders: { canCreateAny: true, canCreateForTeam: () => true },
  }),
}));

vi.mock('@/lib/flags', () => ({
  isQuickBooksEnabled: () => mocks.quickBooksEnabled(),
}));

vi.mock('@/features/equipment/components/hooks/useEquipmentSelection', () => ({
  useEquipmentSelection: () => ({
    allEquipment: [
      { id: 'eq-1', name: 'Forklift 1', default_pm_template_id: null, working_hours: 1500 },
      { id: 'eq-2', name: 'Forklift 2', default_pm_template_id: null, working_hours: 200 },
    ],
    preSelectedEquipment: undefined,
    isEquipmentPreSelected: false,
  }),
}));

vi.mock('@/features/work-orders/hooks/useWorkOrderSubmission', () => ({
  useWorkOrderSubmission: (props: Record<string, unknown>) => {
    mocks.submissionProps.current = props;
    return { submitForm: mocks.submitForm, isLoading: false, isEditMode: false };
  },
}));

// Exercise the real checklist state and save gate. Only the template fetch is stubbed.
vi.mock('@/features/pm-templates/hooks/usePMTemplates', () => ({
  usePMTemplate: (id: string) => ({
    data: id === 'tpl-1' && !mocks.loadingTemplate ? mocks.template : undefined,
    isLoading: mocks.loadingTemplate,
    isError: false,
  }),
}));



// Lightweight stand-ins for the data-heavy side-panel controls.
vi.mock('./WorkOrderEquipmentSelector', () => ({
  WorkOrderEquipmentSelector: ({
    values,
    setValue,
    labelAction,
  }: {
    values: Partial<WorkOrderFormData>;
    setValue: (field: 'equipmentId', value: string) => void;
    labelAction?: React.ReactNode;
  }) => (
    <div>
      <span data-testid="equipment-value">{values.equipmentId || 'none'}</span>
      {labelAction}
      <button type="button" onClick={() => setValue('equipmentId', 'eq-1')}>
        Pick Forklift 1
      </button>
    </div>
  ),
}));

vi.mock('./WorkOrderAssignment', () => ({
  WorkOrderAssignment: ({
    label, labelAction, hint, values, setValue,
  }: {
    label: string;
    labelAction?: React.ReactNode;
    hint?: string;
    values: Pick<WorkOrderFormData, 'assigneeId'>;
    setValue: (field: 'assigneeId', value: string | null) => void;
  }) => (
    <div>
      <select
        aria-label={label}
        value={values.assigneeId ?? ''}
        onChange={(event) => setValue('assigneeId', event.target.value || null)}
      >
        <option value="">Unassigned</option>
        <option value="tech-7">Technician on sheet</option>
      </select>
      {labelAction}
      {hint && <p>{hint}</p>}
    </div>
  ),
}));

vi.mock('./WorkOrderPMToggle', () => ({
  WorkOrderPMToggle: ({
    turnOnSignal,
    setValue,
  }: {
    turnOnSignal?: number;
    setValue: (field: 'hasPM' | 'pmTemplateId', value: boolean | string | null) => void;
  }) => (
    <div data-testid="pm-toggle" data-turn-on-signal={turnOnSignal ?? 0}>
      <button type="button" onClick={() => setValue('hasPM', true)}>
        Include PM without a template
      </button>
      <button
        type="button"
        onClick={() => {
          setValue('hasPM', true);
          setValue('pmTemplateId', 'tpl-1');
        }}
      >
        Include PM with tpl-1
      </button>
    </div>
  ),
}));

function renderForm(props: Partial<React.ComponentProps<typeof WorkOrderForm>> = {}) {
  const onClose = vi.fn();
  render(<WorkOrderForm open onClose={onClose} {...props} />);
  return { onClose };
}

function titleInput(): HTMLInputElement {
  return screen.getByLabelText('Title *') as HTMLInputElement;
}

function enterJobDetails(title: string) {
  fireEvent.change(titleInput(), { target: { value: title } });
  fireEvent.click(screen.getByRole('button', { name: 'Pick Forklift 1' }));
}

function choosePerformer() {
  fireEvent.change(screen.getByLabelText('Performed by'), { target: { value: 'tech-7' } });
}

async function fillRequiredFields(title = 'Hydraulic hose swap') {
  enterJobDetails(title);
  await waitFor(() => expect(screen.getByTestId('submit-button')).toBeEnabled());
}

async function fillCompletedFields(title: string) {
  enterJobDetails(title);
  choosePerformer();
  await waitFor(() => expect(screen.getByTestId('submit-button')).toBeEnabled());
}

function lastSubmitted(): WorkOrderFormData {
  return mocks.submitForm.mock.calls[mocks.submitForm.mock.calls.length - 1][0] as WorkOrderFormData;
}

/** Simulates the save finishing: the submission hook calls back into the form. */
function finishSave() {
  act(() => {
    (mocks.submissionProps.current?.onSuccess as () => void)();
  });
}

describe('WorkOrderForm', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    mocks.canManageOrganization.mockReturnValue(true);
    mocks.quickBooksEnabled.mockReturnValue(true);
    mocks.submitForm.mockResolvedValue(undefined);
    mocks.loadingTemplate = false;
    mocks.memberCount = 2;
  });

  describe('New Work Order mode', () => {
    it('asks before discarding a photo even when no fields have changed', () => {
      const { onClose } = renderForm();
      mockFilePreview();
      const file = new File(['picture'], 'repair.jpg', { type: 'image/jpeg' });
      const input = document.querySelector<HTMLInputElement>('input[type="file"]');
      if (!input) throw new Error('Missing photo upload input');
      fireEvent.change(input, { target: { files: [file] } });
      const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
      try {
        fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
        expect(confirm).toHaveBeenCalledOnce();
        expect(onClose).not.toHaveBeenCalled();
        expect(screen.getByRole('button', { name: /remove repair.jpg/i })).toBeVisible();
      } finally {
        confirm.mockRestore();
      }
    });

    it('focuses the title on open and only needs a title and equipment to submit', async () => {
      renderForm();

      await waitFor(() => expect(titleInput()).toHaveFocus());
      expect(screen.getByTestId('submit-button')).toBeDisabled();

      await fillRequiredFields();
      fireEvent.click(screen.getByTestId('submit-button'));

      await waitFor(() => expect(mocks.submitForm).toHaveBeenCalledTimes(1));
      expect(lastSubmitted()).toMatchObject({
        title: 'Hydraulic hose swap',
        equipmentId: 'eq-1',
        priority: 'medium',
        isHistorical: false,
        description: '',
      });
    });

    it('fills and then appends the title from symptom chips', () => {
      renderForm();

      fireEvent.click(screen.getByRole('button', { name: 'Hydraulic Leak' }));
      expect(titleInput().value).toBe('Hydraulic Leak');

      fireEvent.click(screen.getByRole('button', { name: 'Electrical' }));
      expect(titleInput().value).toBe('Hydraulic Leak, Electrical');

      // A second tap on the same chip does not repeat it.
      fireEvent.click(screen.getByRole('button', { name: 'Electrical' }));
      expect(titleInput().value).toBe('Hydraulic Leak, Electrical');
    });

    it('sets priority with one tap on a pill instead of a dropdown', async () => {
      renderForm();

      expect(screen.getByRole('radio', { name: 'Medium' })).toBeChecked();
      fireEvent.click(screen.getByRole('radio', { name: 'High' }));

      await fillRequiredFields();
      fireEvent.click(screen.getByTestId('submit-button'));

      await waitFor(() => expect(mocks.submitForm).toHaveBeenCalled());
      expect(lastSubmitted().priority).toBe('high');
    });

    it('sets the due date from a quick preset', async () => {
      renderForm();

      fireEvent.click(screen.getByRole('button', { name: 'Due tomorrow' }));

      const tomorrow = new Date();
      tomorrow.setDate(tomorrow.getDate() + 1);
      const expected = serviceDateInputValue(tomorrow);
      await waitFor(() => {
        expect((screen.getByLabelText('Complete by') as HTMLInputElement).value).toBe(expected);
      });
    });

    it('submits with Ctrl+Enter', async () => {
      renderForm();
      await fillRequiredFields();

      fireEvent.keyDown(titleInput(), { key: 'Enter', ctrlKey: true });

      await waitFor(() => expect(mocks.submitForm).toHaveBeenCalledTimes(1));
    });

    it('submits with Ctrl+Enter even when focus has dropped to the page body', async () => {
      renderForm();
      await fillRequiredFields();
      (document.activeElement as HTMLElement | null)?.blur();

      fireEvent.keyDown(document.body, { key: 'Enter', metaKey: true });

      await waitFor(() => expect(mocks.submitForm).toHaveBeenCalledTimes(1));
    });

    it('does not submit on Ctrl+Enter typed inside another open dialog', async () => {
      renderForm();
      await fillRequiredFields();

      const otherDialog = document.createElement('div');
      otherDialog.setAttribute('role', 'dialog');
      const input = document.createElement('input');
      otherDialog.appendChild(input);
      document.body.appendChild(otherDialog);

      try {
        fireEvent.keyDown(input, { key: 'Enter', ctrlKey: true });
        await Promise.resolve();
        expect(mocks.submitForm).not.toHaveBeenCalled();
      } finally {
        otherDialog.remove();
      }
    });

    it('blocks the create button and keyboard shortcut until a PM checklist is chosen', async () => {
      renderForm();
      await fillRequiredFields('Preventative Maintenance');
      fireEvent.click(screen.getByRole('button', { name: 'Include PM without a template' }));
      expect(screen.getByTestId('submit-button')).toBeDisabled();
      expect(screen.queryByText('Standard forklift checklist')).toBeNull();
      fireEvent.keyDown(titleInput(), { key: 'Enter', ctrlKey: true });
      await act(async () => {});
      expect(mocks.submitForm).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('button', { name: 'Include PM with tpl-1' }));
      expect(screen.getByTestId('submit-button')).toBeEnabled();
    });

    it('asks the PM control to turn on when the Preventative Maintenance chip is tapped', () => {
      renderForm();
      expect(screen.getByTestId('pm-toggle')).toHaveAttribute('data-turn-on-signal', '0');

      fireEvent.click(screen.getByRole('button', { name: 'Preventative Maintenance' }));

      expect(titleInput().value).toBe('Preventative Maintenance');
      expect(screen.getByTestId('pm-toggle')).toHaveAttribute('data-turn-on-signal', '1');
    });

    it('hides the Log Completed mode from users who cannot record historical work', () => {
      mocks.canManageOrganization.mockReturnValue(false);
      renderForm();

      expect(screen.queryByRole('radio', { name: 'Log Completed' })).not.toBeInTheDocument();
      expect(screen.getByRole('link', { name: /start a job/i }))
        .toHaveAttribute('href', '/support?guide=field-work%2Fcreate-work-order-from-equipment');
    });
  });

  describe('Log Completed mode', () => {
    it('matches the tutorial to phone intake or finished work without leaving the form', () => {
      renderForm();
      const intake = screen.getByRole('link', { name: /take a service call/i });
      expect(intake).toHaveAttribute('href', '/support?guide=work-orders%2Ftake-a-service-call');
      expect(intake).toHaveAttribute('target', '_blank');
      fireEvent.click(screen.getByRole('radio', { name: 'Log Completed' }));
      expect(screen.getByRole('link', { name: /watch how to enter a finished visit/i }))
        .toHaveAttribute('href', '/support?guide=work-orders%2Flog-finished-paperwork');
    });

    it('keeps a completed entry open and blocks both save paths until reconnected', async () => {
      renderForm();
      fireEvent.click(screen.getByRole('radio', { name: 'Log Completed' }));
      await fillCompletedFields('Hydraulic line');
      fireEvent(window, new Event('offline'));
      expect(screen.getByText(/keep this form open and reconnect/i)).toBeVisible();
      expect(screen.queryByText(/saved locally/i)).not.toBeInTheDocument();
      expect(screen.getByTestId('submit-button')).toBeDisabled();
      fireEvent.keyDown(titleInput(), { key: 'Enter', ctrlKey: true });
      expect(mocks.submitForm).not.toHaveBeenCalled();
      fireEvent(window, new Event('online'));
      expect(screen.getByTestId('submit-button')).toBeEnabled();
      expect(titleInput().value).toBe('Hydraulic line');
    });

    it('keeps an in-progress service sheet when another person joins', async () => {
      mocks.memberCount = 1;
      const form = <WorkOrderForm open onClose={vi.fn()} />;
      const view = render(form);
      expect(screen.getByText(/Assigned to you/)).toBeVisible();
      fireEvent.click(screen.getByRole('radio', { name: 'Log Completed' }));
      enterJobDetails('Repair from old sheet');
      expect(screen.getByTestId('submit-button')).toBeDisabled();
      fireEvent.click(screen.getByRole('button', { name: 'Enter a name' }));
      expect(screen.getByTestId('submit-button')).toBeDisabled();
      fireEvent.change(screen.getByLabelText('Name on the service record'), { target: { value: 'Lee' } });
      mocks.memberCount = 2;
      view.rerender(<WorkOrderForm open onClose={vi.fn()} />);
      expect(screen.getByRole('button', { name: 'Choose a member' })).toBeVisible();
      expect(titleInput().value).toBe('Repair from old sheet');
      await waitFor(() => expect(screen.getByTestId('submit-button')).toBeEnabled());
      fireEvent.click(screen.getByTestId('submit-button'));
      await waitFor(() => expect(mocks.submitForm).toHaveBeenCalledOnce());
      expect(lastSubmitted()).toMatchObject({ performerMode: 'named', performerName: 'Lee', assigneeId: null });
    });

    it('lets a sole owner choose their own work or explicitly record unknown', async () => {
      mocks.memberCount = 1;
      renderForm();
      fireEvent.click(screen.getByRole('radio', { name: 'Log Completed' }));
      enterJobDetails('Unmarked sheet');
      fireEvent.click(screen.getByRole('button', { name: 'I did the work' }));
      await waitFor(() => expect(screen.getByTestId('submit-button')).toBeEnabled());
      fireEvent.click(screen.getByRole('button', { name: 'Unknown' }));
      fireEvent.click(screen.getByTestId('submit-button'));
      await waitFor(() => expect(mocks.submitForm).toHaveBeenCalledOnce());
      expect(lastSubmitted()).toMatchObject({ performerMode: 'unknown', assigneeId: null });
    });

    it('blocks saving and Ctrl+Enter until the actual performer has been selected', async () => {
      renderForm();
      fireEvent.click(screen.getByRole('radio', { name: 'Log Completed' }));
      enterJobDetails('Hydraulic hose swap');

      expect(screen.getByLabelText('Performed by')).toHaveValue('');
      expect(screen.getByText(/Choose who did the work or record a name/i)).toBeVisible();
      expect(screen.getByTestId('submit-button')).toBeDisabled();
      fireEvent.click(screen.getByTestId('submit-button'));
      fireEvent.keyDown(titleInput(), { key: 'Enter', ctrlKey: true });
      await act(async () => {});
      expect(mocks.submitForm).not.toHaveBeenCalled();

      choosePerformer();
      await waitFor(() => expect(screen.getByTestId('submit-button')).toBeEnabled());
      fireEvent.keyDown(titleInput(), { key: 'Enter', ctrlKey: true });
      await waitFor(() => expect(mocks.submitForm).toHaveBeenCalledTimes(1));
      expect(lastSubmitted()).toMatchObject({ status: 'completed', assigneeId: 'tech-7' });
    });

    it('logs a completed work order dated today and kept out of QuickBooks by default', async () => {
      renderForm();

      fireEvent.click(screen.getByRole('radio', { name: 'Log Completed' }));

      const serviceDate = screen.getByLabelText('Completed / Service Date *') as HTMLInputElement;
      expect(serviceDate.value).toBe(serviceDateInputValue(todayServiceDate()));
      expect(screen.queryByLabelText('Complete by')).not.toBeInTheDocument();
      expect(screen.getByRole('switch', { name: 'Ready to sync / bill in QuickBooks' })).not.toBeChecked();
      expect(screen.getByText(/Historical Only \/ Do Not Sync/)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Attach Paper Sheet \/ Photo/ })).toBeInTheDocument();

      await fillCompletedFields('Annual PM');
      fireEvent.click(screen.getByTestId('submit-button'));

      await waitFor(() => expect(mocks.submitForm).toHaveBeenCalledTimes(1));
      const submitted = lastSubmitted();
      expect(submitted).toMatchObject({
        isHistorical: true,
        status: 'completed',
        quickBooksSyncReady: false,
      });
      expect(serviceDateInputValue(submitted.completedDate)).toBe(serviceDateInputValue(todayServiceDate()));
      expect(submitted.historicalStartDate?.getTime()).toBe(submitted.completedDate?.getTime());
    });

    it('uses the exact past service date and the meter reading from the sheet', async () => {
      renderForm();
      fireEvent.click(screen.getByRole('radio', { name: 'Log Completed' }));

      fireEvent.change(screen.getByLabelText('Completed / Service Date *'), {
        target: { value: '2024-03-05' },
      });
      await fillCompletedFields('Paper PM');
      fireEvent.change(screen.getByLabelText('Machine Hours at Service'), { target: { value: '320.5' } });

      // The reading is below the machine's current 1,500 hrs, so the meter will not move.
      expect(screen.getByText(/Current: 1,500 hrs\./)).toBeInTheDocument();
      expect(screen.getByText(/logged to history only/)).toBeInTheDocument();

      fireEvent.click(screen.getByTestId('submit-button'));

      await waitFor(() => expect(mocks.submitForm).toHaveBeenCalledTimes(1));
      const submitted = lastSubmitted();
      expect(serviceDateInputValue(submitted.completedDate)).toBe('2024-03-05');
      expect(submitted.equipmentWorkingHours).toBe(320.5);
    });

    it('keeps the decimal point while a fractional reading is typed', async () => {
      renderForm();
      fireEvent.click(screen.getByRole('radio', { name: 'Log Completed' }));
      await fillCompletedFields('Paper PM');
      const hours = screen.getByLabelText('Machine Hours at Service') as HTMLInputElement;

      // Keystroke by keystroke, as a user types "123.5".
      for (const value of ['1', '12', '123', '123.', '123.5']) {
        fireEvent.change(hours, { target: { value } });
        expect(hours.value).toBe(value);
      }
      // Letters and a second decimal point are ignored.
      fireEvent.change(hours, { target: { value: '123.5.' } });
      fireEvent.change(hours, { target: { value: '123.5a' } });
      expect(hours.value).toBe('123.5');

      fireEvent.click(screen.getByTestId('submit-button'));
      await waitFor(() => expect(mocks.submitForm).toHaveBeenCalledTimes(1));
      expect(lastSubmitted().equipmentWorkingHours).toBe(123.5);
    });

    it('holds the save, including Ctrl+Enter, until the selected PM checklist has loaded', async () => {
      mocks.loadingTemplate = true;
      renderForm();
      fireEvent.click(screen.getByRole('radio', { name: 'Log Completed' }));
      await fillCompletedFields('Paper PM');
      fireEvent.click(screen.getByRole('button', { name: 'Include PM with tpl-1' }));

      await waitFor(() => expect(screen.getByTestId('submit-button')).toBeDisabled());
      fireEvent.keyDown(titleInput(), { key: 'Enter', ctrlKey: true });
      await act(async () => {});
      expect(mocks.submitForm).not.toHaveBeenCalled();
    });

    it('requires a real PM template and a recorded result for each item before Ctrl+Enter', async () => {
      renderForm();
      fireEvent.click(screen.getByRole('radio', { name: 'Log Completed' }));
      await fillCompletedFields('Inspection from paper');
      fireEvent.click(screen.getByRole('button', { name: 'Include PM without a template' }));
      expect(screen.getByText(/Choose the checklist on the sheet/)).toBeVisible();
      expect(screen.getByTestId('submit-button')).toBeDisabled();

      fireEvent.click(screen.getByRole('button', { name: 'Include PM with tpl-1' }));
      fireEvent.click(await screen.findByRole('button', { name: /2 awaiting results/ }));
      const oil = within(screen.getByLabelText('Assessment for Oil'));
      const belts = within(screen.getByLabelText('Assessment for Belts'));
      fireEvent.click(oil.getByRole('radio', { name: 'OK' }));
      expect(screen.getByTestId('submit-button')).toBeDisabled();
      fireEvent.keyDown(titleInput(), { key: 'Enter', ctrlKey: true });
      await act(async () => {});
      expect(mocks.submitForm).not.toHaveBeenCalled();

      fireEvent.click(belts.getByRole('radio', { name: 'Attention' }));
      await waitFor(() => expect(screen.getByTestId('submit-button')).toBeEnabled());
      fireEvent.keyDown(titleInput(), { key: 'Enter', ctrlKey: true });
      await waitFor(() => expect(mocks.submitForm).toHaveBeenCalledTimes(1));
      expect(lastSubmitted()).toMatchObject({ hasPM: true, pmTemplateId: 'tpl-1' });
      const getItems = mocks.submissionProps.current?.getHistoricalChecklist as () => unknown[];
      expect(getItems()).toMatchObject([{ id: 'a', condition: 1 }, { id: 'b', condition: 3 }]);
    });

    it('requires the service date', async () => {
      renderForm();
      fireEvent.click(screen.getByRole('radio', { name: 'Log Completed' }));
      await fillCompletedFields('Paper PM');

      fireEvent.change(screen.getByLabelText('Completed / Service Date *'), { target: { value: '' } });

      await waitFor(() => expect(screen.getByTestId('submit-button')).toBeDisabled());
    });

    it('opts a recent unbilled job into QuickBooks only when the switch is turned on', async () => {
      renderForm();
      fireEvent.click(screen.getByRole('radio', { name: 'Log Completed' }));
      await fillCompletedFields('Unbilled repair');

      fireEvent.click(screen.getByRole('switch', { name: 'Ready to sync / bill in QuickBooks' }));
      fireEvent.click(screen.getByTestId('submit-button'));

      await waitFor(() => expect(mocks.submitForm).toHaveBeenCalledTimes(1));
      expect(lastSubmitted().quickBooksSyncReady).toBe(true);
    });

    it('hides the QuickBooks control when the integration is off', () => {
      mocks.quickBooksEnabled.mockReturnValue(false);
      renderForm();
      fireEvent.click(screen.getByRole('radio', { name: 'Log Completed' }));

      expect(screen.queryByRole('switch', { name: 'Ready to sync / bill in QuickBooks' })).not.toBeInTheDocument();
    });
  });

  describe('rapid entry', () => {
    it('closes the dialog after saving when Create another is off', async () => {
      const { onClose } = renderForm();
      await fillRequiredFields();

      fireEvent.click(screen.getByTestId('submit-button'));
      await waitFor(() => expect(mocks.submitForm).toHaveBeenCalled());
      finishSave();

      expect(onClose).toHaveBeenCalledTimes(1);
      expect(mocks.submissionProps.current).toMatchObject({ keepOpen: false, rapidEntry: false });
    });

    it('only offers pins while Create another is on', () => {
      renderForm();

      expect(screen.queryByRole('button', { name: /Pin Equipment/ })).not.toBeInTheDocument();

      fireEvent.click(screen.getByRole('switch', { name: 'Create another' }));

      expect(screen.getByRole('button', { name: /Pin Equipment/ })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Pin Assignee/ })).toBeInTheDocument();
      expect(mocks.submissionProps.current).toMatchObject({ keepOpen: true, rapidEntry: true });
    });

    it('stays open, clears the record fields, keeps the mode and pinned fields, and refocuses the title', async () => {
      const { onClose } = renderForm();

      fireEvent.click(screen.getByRole('switch', { name: 'Create another' }));
      fireEvent.click(screen.getByRole('radio', { name: 'Log Completed' }));
      fireEvent.change(screen.getByLabelText('Completed / Service Date *'), {
        target: { value: '2024-03-05' },
      });
      await fillCompletedFields('First sheet');
      fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'Changed filters' } });
      fireEvent.change(screen.getByLabelText('Machine Hours at Service'), { target: { value: '410' } });

      fireEvent.click(screen.getByRole('button', { name: /Pin Equipment/ }));
      fireEvent.click(screen.getByRole('button', { name: /Pin Completed Date/ }));

      fireEvent.click(screen.getByTestId('submit-button'));
      await waitFor(() => expect(mocks.submitForm).toHaveBeenCalledTimes(1));
      finishSave();

      expect(onClose).not.toHaveBeenCalled();
      await waitFor(() => expect(titleInput().value).toBe(''));
      expect((screen.getByLabelText('Description') as HTMLTextAreaElement).value).toBe('');
      expect((screen.getByLabelText('Machine Hours at Service') as HTMLInputElement).value).toBe('');
      // Mode and pinned fields carry over to the next record.
      expect(screen.getByRole('radio', { name: 'Log Completed' })).toBeChecked();
      expect(screen.getByTestId('equipment-value')).toHaveTextContent('eq-1');
      expect(screen.getByLabelText('Performed by')).toHaveValue('');
      expect((screen.getByLabelText('Completed / Service Date *') as HTMLInputElement).value).toBe('2024-03-05');
      await waitFor(() => expect(titleInput()).toHaveFocus());

      fireEvent.change(titleInput(), { target: { value: 'Second sheet' } });
      expect(screen.getByTestId('submit-button')).toBeDisabled();
      fireEvent.keyDown(titleInput(), { key: 'Enter', ctrlKey: true });
      await act(async () => {});
      expect(mocks.submitForm).toHaveBeenCalledTimes(1);
    });

    it('preserves a pinned performer while clearing unpinned equipment and resetting the date', async () => {
      renderForm();

      fireEvent.click(screen.getByRole('switch', { name: 'Create another' }));
      fireEvent.click(screen.getByRole('radio', { name: 'Log Completed' }));
      fireEvent.change(screen.getByLabelText('Completed / Service Date *'), {
        target: { value: '2024-03-05' },
      });
      await fillCompletedFields('First sheet');
      fireEvent.click(screen.getByRole('button', { name: /Pin Performed by/ }));

      fireEvent.click(screen.getByTestId('submit-button'));
      await waitFor(() => expect(mocks.submitForm).toHaveBeenCalledTimes(1));
      finishSave();

      await waitFor(() => expect(screen.getByTestId('equipment-value')).toHaveTextContent('none'));
      expect(screen.getByLabelText('Performed by')).toHaveValue('tech-7');
      expect((screen.getByLabelText('Completed / Service Date *') as HTMLInputElement).value).toBe(
        serviceDateInputValue(todayServiceDate()),
      );
    });

    it('remembers the Create another choice for the next time the dialog opens', () => {
      const first = render(<WorkOrderForm open onClose={vi.fn()} />);
      fireEvent.click(screen.getByRole('switch', { name: 'Create another' }));
      first.unmount();

      render(<WorkOrderForm open onClose={vi.fn()} />);

      expect(screen.getByRole('switch', { name: 'Create another' })).toBeChecked();
    });
  });
});
