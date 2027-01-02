import { optionalSecret } from "./require-secret.ts";

const HEARTBEATS = {
  "queue-worker": "BETTER_STACK_QUEUE_HEARTBEAT_URL",
  "quickbooks-refresh-tokens": "BETTER_STACK_QUICKBOOKS_HEARTBEAT_URL",
  "quickbooks-sync-invoice-status": "BETTER_STACK_INVOICE_SYNC_HEARTBEAT_URL",
} as const;

type Job = keyof typeof HEARTBEATS;

// Supabase keeps background work alive after the response. Local Deno awaits it.
declare const EdgeRuntime: { waitUntil(task: Promise<void>): void } | undefined;

async function ping(job: Job): Promise<void> {
  try {
    const url = optionalSecret(HEARTBEATS[job])?.trim();
    if (!url) return;
    // Only accept an unadorned Better Stack heartbeat URL. Never forward a
    // request body, authorization header, error detail, or redirect.
    if (!/^https:\/\/incidents\.betterstack\.com\/api\/v1\/heartbeat\/[A-Za-z0-9_-]+$/.test(url)) {
      console.warn("Invalid heartbeat configuration", { job });
      return;
    }
    const response = await fetch(url, {
      method: "GET",
      credentials: "omit",
      redirect: "error",
      signal: AbortSignal.timeout(2000),
    });
    await response.body?.cancel();
    if (!response.ok) console.warn("Heartbeat rejected", { job, status: response.status });
  } catch {
    // Network exceptions can include the secret URL. Never log them or retry work.
    console.warn("Heartbeat unavailable", { job });
  }
}

export async function reportJobSuccess(job: Job): Promise<void> {
  const task = ping(job);
  if (typeof EdgeRuntime !== "undefined") {
    try {
      EdgeRuntime.waitUntil(task);
      return;
    } catch {
      // Finish the same bounded request locally if the runtime is shutting down.
    }
  }
  await task;
}
