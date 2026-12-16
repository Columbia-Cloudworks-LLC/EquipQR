import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@vitest-harness/utils/test-utils';
import { OfflineAwareWorkOrderService } from '@/services/offlineAwareService';
import { useWorkTimer } from '../hooks/useWorkTimer';
import { elapsedMs, pauseClock, readClock, recoverLegacyTimer, timerKey, writeClock } from '../services/laborClock';
import { LaborTimer } from './LaborTimer';

vi.mock('@/contexts/OrganizationContext', () => ({ useOrganization: () => ({ currentOrganization: { id: 'org' } }) }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'tech' } }) }));
vi.mock('@/hooks/useAppToast', () => ({ useAppToast: () => ({ toast: vi.fn() }) }));

const consent = 'equipqr:cookie-consent';
const key = timerKey('org', 'tech', 'order');
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
function Ticket() {
  const timer = useWorkTimer('order', 'org', 'tech');
  return <LaborTimer workOrderId="order" timer={timer} editable />;
}

describe('Labor timer', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    writeClock(key, null);
    localStorage.removeItem(consent);
    localStorage.removeItem('eqr_work_timer_order');
  });

  it('keeps time in memory without consent and isolates it by organization, technician and ticket', () => {
    localStorage.removeItem(consent);
    writeClock(key, { id: 'test', elapsedMs: 1800, startedAt: 500 });
    expect(localStorage.getItem(key)).toBeNull();
    expect(readClock(timerKey('other', 'tech', 'order'))).toBeNull();
    expect(readClock(timerKey('org', 'someone', 'order'))).toBeNull();
    expect(readClock(timerKey('org', 'tech', 'other'))).toBeNull();
    vi.spyOn(Date, 'now').mockReturnValue(300);
    const paused = pauseClock(key);
    expect(paused?.startedAt).toBeNull();
    expect(paused && elapsedMs(paused, 10000)).toBe(1800);
  });

  it('persists accumulated time only, excludes breaks, and requires confirmation to discard', () => {
    localStorage.setItem(consent, 'accepted');
    localStorage.setItem(key, 'invalid');
    const now = vi.spyOn(Date, 'now').mockReturnValue(1500);
    const first = render(<Ticket />);
    click('Start timer');
    now.mockReturnValue(31500);
    click('Pause timer');
    const stored = localStorage.getItem(key);
    expect(stored).toContain('"elapsedMs":30000');
    first.unmount();
    now.mockReturnValue(800000);
    render(<Ticket />);
    expect(screen.getByText('00:00:30')).toBeVisible();
    click('Resume timer');
    now.mockReturnValue(830000);
    click('Discard');
    click('Keep');
    expect(screen.getByText('00:01:00')).toBeVisible();
    click('Discard');
    click('Discard time');
    expect(readClock(key)).toBeNull();
  });

  it.each([true, false])('requires confirmation before recovering an older timer (running %s)', running => {
    localStorage.setItem(consent, 'accepted');
    vi.spyOn(Date, 'now').mockReturnValue(100000);
    const legacy = 'eqr_work_timer_order';
    localStorage.setItem(legacy, JSON.stringify({
      workOrderId: 'order', startTime: running ? 40000 : 0, accumulatedSeconds: 30, isRunning: running,
    }));
    render(<Ticket />);
    expect(readClock(key)).toBeNull();
    click('Recover previous timer');
    click('Leave it');
    expect(localStorage.getItem(legacy)).not.toBeNull();
    expect(readClock(key)).toBeNull();
    click('Recover previous timer');
    click('I started this timer');
    expect(readClock(key)).toMatchObject({ elapsedMs: running ? 90000 : 30000, startedAt: null });
    expect(localStorage.getItem(legacy)).toBeNull();
    expect(readClock(timerKey('org', 'other', 'order'))).toBeNull();
    expect(screen.getByRole('button', { name: 'Resume timer' })).toBeVisible();
  });

  it('ignores a mismatched old ticket and does not replace a live timer', () => {
    localStorage.setItem(consent, 'accepted');
    const legacy = 'eqr_work_timer_order';
    const saved = { workOrderId: 'other', startTime: 0, accumulatedSeconds: 42, isRunning: false };
    localStorage.setItem(legacy, JSON.stringify(saved));
    expect(recoverLegacyTimer(key, 'order')).toBe(false);
    writeClock(key, { id: 'mine', elapsedMs: 3500, startedAt: null });
    localStorage.setItem(legacy, JSON.stringify({ ...saved, workOrderId: 'order' }));
    expect(recoverLegacyTimer(key, 'order')).toBe(false);
    expect(readClock(key)?.id).toBe('mine');
    localStorage.removeItem(legacy);
  });

  it('retains edited hours and the same charge ID across cancel, failure and offline retry', async () => {
    localStorage.setItem(consent, 'accepted');
    const save = vi.spyOn(OfflineAwareWorkOrderService.prototype, 'saveCharge')
      .mockRejectedValueOnce(new Error('Connection lost'))
      .mockResolvedValue({ data: null, queuedOffline: true });
    writeClock(key, { id: 'line-id', elapsedMs: 1800000, startedAt: null });
    render(<Ticket />);
    click('Log labor');
    expect(screen.getByLabelText('Hours')).toHaveValue('0.50');
    fireEvent.change(screen.getByLabelText('Hours'), { target: { value: '1.25' } });
    fireEvent.change(screen.getByLabelText(/Hourly rate/), { target: { value: '96' } });
    click('Cancel');
    expect(save).not.toHaveBeenCalled();
    expect(localStorage.getItem(key)).not.toContain('1.25');
    click('Log labor');
    click('Save labor');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save labor' })).toBeEnabled());
    expect(readClock(key)?.id).toBe('line-id');
    click('Save labor');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(save).toHaveBeenCalledTimes(2);
    expect(save.mock.calls[0]).toEqual(save.mock.calls[1]);
    expect(save).toHaveBeenCalledWith({
      costId: 'line-id', workOrderId: 'order', description: 'Labor', quantity: 1.25, unitPriceCents: 9600,
    });
    expect(readClock(key)).toBeNull();
  });
});
