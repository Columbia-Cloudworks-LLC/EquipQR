import React from 'react';
import { render, screen, fireEvent } from '@vitest-harness/utils/test-utils';
import { describe, it, expect, vi } from 'vitest';
import { AuditLogTimeRangePicker } from './AuditLogTimeRangePicker';
import { DEFAULT_AUDIT_TIME_PRESET } from '@/types/audit';

vi.mock('@/hooks/useFormatTimestamp', () => ({
  useFormatTimestamp: () => ({ timeZone: 'America/Chicago' }),
}));

describe('AuditLogTimeRangePicker', () => {
  it('rejects tomorrow using the account time zone near midnight UTC', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date('2026-04-11T01:00:00Z'));
      const onChange = vi.fn();
      render(<AuditLogTimeRangePicker preset="custom" onChange={onChange} />);
      fireEvent.click(screen.getByRole('button', { name: /custom date range/i }));
      const start = screen.getByLabelText(/start date/i);
      expect(start).toHaveAttribute('max', '2026-04-10');
      fireEvent.change(start, { target: { value: '2026-04-11' } });
      fireEvent.change(screen.getByLabelText(/end date/i), { target: { value: '2026-04-11' } });
      expect(screen.getByRole('alert')).toHaveTextContent(/today or an earlier date/i);
      expect(screen.getByRole('button', { name: 'Apply' })).toBeDisabled();
      expect(onChange).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('rejects reversed dates and preserves a 23-hour local day at daylight saving time', () => {
    const onChange = vi.fn();
    render(<AuditLogTimeRangePicker preset="custom" onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: /custom date range/i }));
    const apply = screen.getByRole('button', { name: 'Apply' });
    fireEvent.change(screen.getByLabelText(/start date/i), { target: { value: '2026-03-08' } });
    fireEvent.change(screen.getByLabelText(/end date/i), { target: { value: '2026-03-07' } });
    expect(apply).toBeDisabled();
    expect(screen.getByRole('alert')).toHaveTextContent(/end date/i);
    fireEvent.change(screen.getByLabelText(/end date/i), { target: { value: '2026-03-08' } });
    fireEvent.click(apply);
    expect(onChange).toHaveBeenCalledWith('custom', '2026-03-08T06:00:00.000Z', '2026-03-09T05:00:00.000Z');
  });

  it('offers a deliberate full-day expansion of a partial bucket', () => {
    const onChange = vi.fn();
    render(<AuditLogTimeRangePicker preset="custom" isoFrom="2026-04-10T10:00:00.000Z"
      isoTo="2026-04-10T10:00:23.042Z" onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: /custom date range/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /custom date range/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Use full days' }));
    expect(onChange).toHaveBeenCalledWith('custom', '2026-04-10T05:00:00.000Z', '2026-04-11T05:00:00.000Z');
  });

  it('renders the All time preset control alongside rolling-window presets', () => {
    const onChange = vi.fn();
    render(
      <AuditLogTimeRangePicker preset={DEFAULT_AUDIT_TIME_PRESET} onChange={onChange} />
    );

    const allTime = screen.getByRole('radio', { name: 'All time' });
    expect(allTime).toBeInTheDocument();
    fireEvent.click(allTime);
    expect(onChange).toHaveBeenCalledWith('all');
  });

  it('emits an exclusive upper bound for the custom "To" date on Apply', () => {
    const onChange = vi.fn();
    render(
      <AuditLogTimeRangePicker
        preset="custom"
        isoFrom="2026-04-08T05:00:00.000Z"
        isoTo="2026-04-21T05:00:00.000Z"
        onChange={onChange}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /custom date range/i }));

    const fromInput = screen.getByLabelText(/custom range start date/i);
    const toInput = screen.getByLabelText(/custom range end date/i);
    fireEvent.change(fromInput, { target: { value: '2026-04-10' } });
    fireEvent.change(toInput, { target: { value: '2026-04-20' } });

    fireEvent.click(screen.getByRole('button', { name: /^apply$/i }));

    expect(onChange).toHaveBeenCalledTimes(1);
    const [, fromIso, toIso] = onChange.mock.calls[0];
    expect(typeof fromIso).toBe('string');
    expect(typeof toIso).toBe('string');
    expect(fromIso).toMatch(/2026-04-10/);
    const toMs = new Date(toIso as string).getTime();
    const expectedExclusive = Date.parse('2026-04-21T05:00:00Z');
    expect(toMs).toBe(expectedExclusive);
  });
});
