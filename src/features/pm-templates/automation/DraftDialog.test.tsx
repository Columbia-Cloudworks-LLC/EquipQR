import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DraftDialog } from './DraftDialog';
import type { Schedule } from './pmDrafts';

const mutate = vi.hoisted(() => vi.fn());
vi.mock('./pmDrafts', () => ({ useDraftChange: () => ({ mutate, isPending: false, isError: false }) }));

const rule: Schedule = {
  equipmentId: 'lift', equipmentName: 'Lift', configured: true, paused: false, template: 'Inspection',
  templateId: 'checklist', hold: null, intervalType: 'hours', intervalValue: 250, extraValue: null,
  lastDate: '2026-12-01', lastHours: 0, lastPmId: null, meterFromHistory: false, serviceDue: true,
  fromHistory: false, dueDate: null, dueHours: 250, meter: 255, workOrderId: null, draftId: 'draft',
  title: 'Inspection · Lift', description: 'Meter service due at 250 h',
};

describe('PM draft work order title', () => {
  beforeEach(() => mutate.mockClear());

  it('shows how to fix an oversized title and blocks both click and form submission', () => {
    render(<DraftDialog org="shop" rule={rule} mode="submit" close={vi.fn()} />);
    const input = screen.getByLabelText('Work order title');
    const submit = screen.getByRole('button', { name: 'Submit work order' });
    const title = '🔧'.repeat(100);
    fireEvent.change(input, { target: { value: title + 'x' } });
    expect(input).toHaveAccessibleDescription(/101.*100/);
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(submit).toBeDisabled();
    fireEvent.submit(submit);
    expect(mutate).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: title } });
    expect(submit).toBeEnabled();
    fireEvent.click(submit);
    expect(mutate).toHaveBeenCalledWith({
      action: 'submit', params: { draftId: rule.draftId, title, description: rule.description },
    });
  });

  it('opens an older generated draft at the database limit without cutting a Unicode character', () => {
    const prefix = 'A'.repeat(99) + '🔧';
    render(<DraftDialog org="shop" rule={{ ...rule, title: prefix + ' extra' }} mode="submit" close={vi.fn()} />);
    expect(screen.getByLabelText('Work order title')).toHaveValue(prefix);
    expect(screen.getByLabelText('Scope')).toHaveValue(rule.description);
    expect(screen.getByRole('button', { name: 'Submit work order' })).toBeEnabled();
  });
});
