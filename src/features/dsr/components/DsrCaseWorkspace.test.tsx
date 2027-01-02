import { fireEvent, render, screen } from '@vitest-harness/utils/test-utils';
import { expect, it, vi } from 'vitest';
import type { DsrRequest } from '../api/dsrApi';
import { DsrCaseWorkspace } from './DsrCaseWorkspace';

const request: DsrRequest = {
  id: 'r', status: 'processing', request_type: 'access', requester_email: 'case@example.test',
  requester_name: 'Example', organization_id: 'org', due_at: '2026-11-01', extended_due_at: null,
  received_at: '2026-10-01', updated_at: '2026-10-01', export_artifacts: null,
  required_checklist_steps: ['verify_identity', 'search_systems', 'fulfill_request'],
  checklist_progress: { verify_identity: { completed_at: '2026-10-02' } },
};

it('shows the intake text as plain text only to case managers', () => {
  const props = { request: { ...request, details: 'Please correct <name>' }, events: [], pending: false, onMutate: vi.fn() };
  const { rerender } = render(<DsrCaseWorkspace {...props} canManageDsr />);
  expect(screen.getByText('Please correct <name>')).toBeVisible();
  rerender(<DsrCaseWorkspace {...props} canManageDsr={false} />);
  expect(screen.queryByText('Please correct <name>')).toBeNull();
});

it('requires a summary and waits for confirmed completion of every required step', () => {
  const onMutate = vi.fn().mockResolvedValue(undefined);
  const props = { request, events: [], pending: false, canManageDsr: true, onMutate };
  const { rerender } = render(<DsrCaseWorkspace {...props} />);
  expect(screen.getByRole('button', { name: 'Complete' })).toBeDisabled();
  const record = screen.getAllByRole('button', { name: 'Record step' })[0];
  expect(record).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Summary for search systems'), { target: { value: 'Reviewed records' } });
  fireEvent.click(record);
  expect(onMutate).toHaveBeenCalledWith('record_fulfillment_step', {
    summary: 'Reviewed records', details: { step: 'search_systems' },
  });
  const done = { completed_at: '2026-10-03' };
  rerender(<DsrCaseWorkspace {...props} request={{ ...request, checklist_progress: {
    ...request.checklist_progress, search_systems: done, fulfill_request: done,
  } }} />);
  expect(screen.getByRole('button', { name: 'Complete' })).toBeEnabled();
});

it('shows a disabled mail environment without inviting another attempt', () => {
  render(<DsrCaseWorkspace request={request} canManageDsr pending={false} onMutate={vi.fn()} events={[{
    id: 'ev', dsr_request_id: request.id, created_at: '2026-10-02', actor_id: null, actor_email: null,
    event_type: 'notice_failed', details: { outcome: 'disabled', action: 'extend' }, summary: 'Email disabled',
  }]} />);
  expect(screen.getByRole('alert')).toHaveTextContent('Email disabled');
  expect(screen.queryByRole('button', { name: /retry notice/i })).not.toBeInTheDocument();
});
