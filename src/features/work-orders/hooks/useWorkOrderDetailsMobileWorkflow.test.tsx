import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WorkOrderStatus } from '@/features/work-orders/types/workOrder';
import { useWorkOrderDetailsMobileWorkflow } from './useWorkOrderDetailsMobileWorkflow';
import { useWorkTimer } from './useWorkTimer';

const { mutate, notify } = vi.hoisted(() => ({
  mutate: vi.fn((_args: { newStatus: WorkOrderStatus }, options: { onSuccess?: () => void }) => options.onSuccess?.()),
  notify: vi.fn<(_message: string, options: { action: { onClick: () => void } }) => void>(),
}));
vi.mock('./useWorkOrderStatusUpdate', () => ({ useWorkOrderStatusUpdate: () => ({ mutate }) }));
vi.mock('./useWorkOrderAcceptance', () => ({ useWorkOrderAcceptance: () => ({}) }));
vi.mock('sonner', () => ({ toast: notify }));
vi.mock('@/contexts/CookieConsentContext', () => ({ useWhenPreferenceStorageAllowed: vi.fn() }));
vi.mock('@/lib/cookieConsent', () => ({
  getPreferenceLocalStorage: (key: string) => localStorage.getItem(key),
  setPreferenceLocalStorage: (key: string, value: string) => {
    localStorage.setItem(key, value);
    return true;
  },
  removePreferenceLocalStorage: (key: string) => localStorage.removeItem(key),
}));

function pauseOrder(refresh = true) {
  const hook = renderHook(({ id, status }: { id: string; status: WorkOrderStatus }) => {
    const workTimer = useWorkTimer(id, 'org', 'user');
    const workflow = useWorkOrderDetailsMobileWorkflow({
      workOrder: { id, status, updated_at: status, assignee_id: null }, organizationId: 'org', workTimer,
    });
    return { ...workflow, workTimer };
  }, { initialProps: { id: 'wo', status: 'assigned' as WorkOrderStatus } });
  act(() => hook.result.current.startMobileWorkOrder());
  hook.rerender({ id: 'wo', status: 'in_progress' });
  act(() => { vi.advanceTimersByTime(12000); });
  act(() => hook.result.current.pauseResumeMobileWorkOrder());
  if (refresh) hook.rerender({ id: 'wo', status: 'on_hold' });
  expect(hook.result.current.workTimer).toMatchObject({ isRunning: false, elapsedSeconds: 12 });
  return { ...hook, undo: notify.mock.calls[0][1].action.onClick };
}

describe('mobile pause and Undo', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    vi.useFakeTimers();
  });
  afterEach(() => { vi.useRealTimers(); });

  it('resumes the paused timer with its accumulated time and the current order version', () => {
    const { result, undo } = pauseOrder();
    act(() => { vi.advanceTimersByTime(2000); });
    act(() => undo());
    expect(result.current.workTimer).toMatchObject({ isRunning: true, elapsedSeconds: 12 });
    expect(mutate).toHaveBeenLastCalledWith(expect.objectContaining({
      newStatus: 'in_progress', serverUpdatedAt: 'on_hold',
    }), expect.anything());
  });

  it('allows immediate Undo before the paused status refetch completes', () => {
    const { result, undo } = pauseOrder(false);
    act(() => undo());
    expect(result.current.workTimer).toMatchObject({ isRunning: true, elapsedSeconds: 12 });
    expect(mutate).toHaveBeenCalledTimes(3);
  });

  it('ignores Undo after navigating to a different order', () => {
    const { rerender, undo } = pauseOrder();
    rerender({ id: 'other', status: 'on_hold' });
    act(() => undo());
    expect(mutate).toHaveBeenCalledTimes(2);
  });
});
