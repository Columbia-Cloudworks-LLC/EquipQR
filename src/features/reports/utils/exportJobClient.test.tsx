/**
 * @vitest-environment jsdom
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';

const { toastMock, updateMock, dismissMock } = vi.hoisted(() => {
  const updateMock = vi.fn();
  const dismissMock = vi.fn();
  const toastMock = vi.fn(() => ({
    id: 'toast-1',
    update: updateMock,
    dismiss: dismissMock,
  }));
  return { toastMock, updateMock, dismissMock };
});

vi.mock('@/hooks/use-toast', () => ({
  toast: toastMock,
}));

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    rpc: vi.fn(),
    functions: { invoke: vi.fn() },
    storage: {
      from: vi.fn(() => ({
        createSignedUrl: vi.fn(),
      })),
    },
  },
}));

vi.mock('@/utils/exportUtils', () => ({
  downloadBlob: vi.fn(),
}));

vi.mock('@/utils/logger', () => ({
  logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn() },
}));

import {
  showExportLoadingToast,
  downloadExportJobResult,
  waitForExportJob,
} from '@/features/reports/utils/exportJobClient';
import { supabase } from '@/integrations/supabase/client';

describe('showExportLoadingToast', () => {
  beforeEach(() => {
    toastMock.mockClear();
    updateMock.mockClear();
    dismissMock.mockClear();
  });

  it('shows a persistent loading toast', () => {
    showExportLoadingToast('Preparing equipment report');
    expect(toastMock).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Export in progress',
        duration: Infinity,
      }),
    );
  });

  it('updates to success with optional download action', () => {
    const loading = showExportLoadingToast('Exporting');
    loading.updateSuccess('Done', 'https://example.test/file.csv');
    expect(updateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Export Complete',
        description: 'Done',
      }),
    );
  });

  it('updates to error state', () => {
    const loading = showExportLoadingToast('Exporting');
    loading.updateError('boom');
    expect(updateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Export Failed',
        description: 'boom',
        variant: 'destructive',
      }),
    );
  });
});

describe('waitForExportJob', () => {
  beforeEach(() => {
    vi.mocked(supabase.rpc).mockReset();
  });

  it('S7 backs off for five minutes and stops immediately on cancellation', async () => {
    vi.useFakeTimers();
    try {
      vi.mocked(supabase.rpc).mockResolvedValue({ data: { success: true, status: 'pending' }, error: null } as never);
      const done = expect(waitForExportJob('pending')).rejects.toThrow('timed out');
      await vi.advanceTimersByTimeAsync(300000);
      await done;
      expect(vi.mocked(supabase.rpc).mock.calls.length).toBeLessThanOrEqual(25);
      const controller = new AbortController();
      const cancelled = expect(waitForExportJob('cancel', { signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' });
      await vi.advanceTimersByTimeAsync(30);
      const calls = vi.mocked(supabase.rpc).mock.calls.length;
      controller.abort();
      await vi.advanceTimersByTimeAsync(30000);
      await cancelled;
      expect(supabase.rpc).toHaveBeenCalledTimes(calls);
    } finally { vi.useRealTimers(); }
  });

  it('fails immediately when get_export_job_status returns not_found', async () => {
    vi.mocked(supabase.rpc).mockResolvedValue({
      data: { success: false, code: 'not_found' },
      error: null,
    } as never);

    await expect(
      waitForExportJob('missing-job', { intervalMs: 10, timeoutMs: 1000 }),
    ).rejects.toThrow('Export job not found');
    expect(supabase.rpc).toHaveBeenCalledTimes(1);
  });

  it('returns the expiry reason immediately without retrying or starting a download', async () => {
    const failed = {
      success: true, status: 'failed', jobId: 'expired', errorMessage: 'Export expired. Run it again.',
    };
    vi.mocked(supabase.rpc).mockResolvedValue({ data: failed, error: null } as never);

    await expect(waitForExportJob('expired')).resolves.toEqual(failed);
    expect(supabase.rpc).toHaveBeenCalledTimes(1);
    expect(supabase.functions.invoke).not.toHaveBeenCalled();
  });

  it('returns when status reaches a terminal state', async () => {
    vi.mocked(supabase.rpc).mockResolvedValue({
      data: {
        success: true,
        status: 'completed',
        jobId: 'job-1',
        rowCount: 3,
        resultUrl: 'https://example.test/file.csv',
      },
      error: null,
    } as never);

    const status = await waitForExportJob('job-1', {
      intervalMs: 10,
      timeoutMs: 1000,
    });
    expect(status.status).toBe('completed');
    expect(status.rowCount).toBe(3);
  });
});

it('reauthorizes after five minutes and never follows a stored link after revocation', async () => {
  vi.useFakeTimers();
  const fetcher = vi.fn().mockResolvedValue(new Response('csv'));
  vi.stubGlobal('fetch', fetcher);
  try {
    vi.mocked(supabase.functions.invoke)
      .mockResolvedValueOnce({ data: { url: 'https://example.test/new' }, error: null })
      .mockResolvedValueOnce({ data: null, error: new Error('revoked') });
    const status = { success: true, status: 'completed', jobId: 'job', resultUrl: 'unused' };
    await downloadExportJobResult(status, 'report.csv');
    vi.advanceTimersByTime(301000);
    await expect(downloadExportJobResult(status, 'report.csv')).rejects.toThrow('no longer available');
    expect(supabase.functions.invoke).toHaveBeenCalledTimes(2);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher).toHaveBeenCalledWith('https://example.test/new', expect.anything());
  } finally {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  }
});
