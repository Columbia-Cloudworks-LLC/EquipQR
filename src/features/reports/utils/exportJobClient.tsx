import { toast } from '@/hooks/use-toast';
import { ToastAction } from '@/components/ui/toast';
import { supabase } from '@/integrations/supabase/client';
import { downloadBlob } from '@/utils/exportUtils';

export type ExportJobStatus = {
  success: boolean;
  jobId?: string;
  status?: string;
  reportType?: string;
  rowCount?: number;
  errorMessage?: string | null;
  code?: string;
};

const TERMINAL = new Set(['completed', 'failed', 'rate_limited']);

/**
 * Show a persistent loading toast while an export (sync or async) is in flight.
 * Returns update/dismiss helpers so callers can flip to success/error.
 */
export function showExportLoadingToast(label: string) {
  const handle = toast({
    title: 'Export in progress',
    description: `${label} — this can take a few seconds. Please keep this tab open.`,
    duration: Infinity,
  });

  return {
    id: handle.id,
    updateSuccess: (description: string, downloadUrl?: string) => {
      handle.update({
        id: handle.id,
        title: 'Export Complete',
        description,
        duration: 8000,
        action: downloadUrl
          ? (
              <ToastAction
                altText="Download export"
                onClick={() => window.open(downloadUrl, '_blank', 'noopener,noreferrer')}
              >
                Download
              </ToastAction>
            )
          : undefined,
      });
    },
    updateError: (description: string) => {
      handle.update({
        id: handle.id,
        title: 'Export Failed',
        description,
        variant: 'destructive',
        duration: 8000,
      });
    },
    dismiss: () => handle.dismiss(),
  };
}

export async function getExportJobStatus(jobId: string): Promise<ExportJobStatus> {
  const { data, error } = await supabase.rpc('get_export_job_status', {
    p_job_id: jobId,
  });
  if (error) {
    throw new Error(error.message);
  }
  return (data ?? { success: false }) as ExportJobStatus;
}

/**
 * Poll get_export_job_status until terminal, then download via signed URL when present.
 */
export async function waitForExportJob(
  jobId: string,
  options?: {
    intervalMs?: number;
    timeoutMs?: number;
    onStatus?: (status: ExportJobStatus) => void;
    signal?: AbortSignal;
  },
): Promise<ExportJobStatus> {
  const intervalMs = options?.intervalMs ?? 1500;
  const timeoutMs = options?.timeoutMs ?? 5 * 60 * 1000;
  const started = Date.now();
  const signal = options?.signal;
  let attempt = 0;
  while (Date.now() - started < timeoutMs) {
    signal?.throwIfAborted();
    const status = await getExportJobStatus(jobId);
    signal?.throwIfAborted();
    options?.onStatus?.(status);

    if (status.success === false) {
      if (status.code === 'not_found') {
        throw new Error('Export job not found');
      }
      if (status.code === 'rate_limited' || status.status === 'rate_limited') {
        throw new Error(
          status.errorMessage ||
            'Rate limit exceeded. Please wait before requesting another export.',
        );
      }
      throw new Error(
        status.errorMessage ||
          (status.code ? `Export job error: ${status.code}` : 'Export job failed'),
      );
    }

    if (status.status && TERMINAL.has(status.status)) {
      return status;
    }
    const delay = options?.intervalMs ?? Math.min(15000, intervalMs * 2 ** attempt++) + Math.random() * 500;
    await new Promise<void>((resolve, reject) => {
      const abort = () => {
        clearTimeout(timer);
        reject(signal?.reason);
      };
      const timer = setTimeout(() => {
        signal?.removeEventListener('abort', abort);
        resolve();
      }, Math.min(delay, timeoutMs - (Date.now() - started)));
      signal?.addEventListener('abort', abort, { once: true });
      if (signal?.aborted) abort();
    });
  }

  throw new Error('Export timed out. Check notifications later or try again.');
}

export async function downloadExportJobResult(
  status: ExportJobStatus,
  filename: string,
): Promise<void> {
  if (!status.jobId || status.status !== 'completed') throw new Error('Export is not ready');
  // Always reauthorize on download. Never use a persisted URL or a client-supplied object path.
  const { data, error } = await supabase.functions.invoke<{ url: string }>(
    'export-report?download=' + encodeURIComponent(status.jobId),
    { body: {} },
  );
  if (error || !data?.url) throw new Error('Export is no longer available');
  const response = await fetch(data.url, { cache: 'no-store', referrerPolicy: 'no-referrer' });
  if (!response.ok) {
    throw new Error(`Failed to download export (${response.status})`);
  }
  downloadBlob(await response.blob(), filename);
}
