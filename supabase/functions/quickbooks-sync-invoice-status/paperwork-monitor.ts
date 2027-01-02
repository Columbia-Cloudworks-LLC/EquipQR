import { hasGatewayAnonRole } from "../_shared/service-role-auth.ts";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.45.0";
import {
  checkOriginalPaper,
  type PaperworkContext,
} from "../quickbooks-export-invoice/qbo-paperwork.ts";
import { object, text } from "../quickbooks-export-invoice/qbo-paperwork-lines.ts";

async function monitor(
  client: SupabaseClient,
  action: string,
  data: Record<string, unknown> = {},
): Promise<unknown> {
  const result = await client.rpc("paperwork_monitor", { p_action: action, p_data: data });
  if (result.error) throw new Error("Invoice monitoring is unavailable.");
  if (["attempt", "success"].includes(action) && result.data !== true) {
    throw new Error("Invoice monitoring write was not confirmed.");
  }
  return result.data;
}

// The scheduler's legacy anon JWT and the runtime's injected anon key may
// differ after rotation. The gateway verifies the JWT for this project. The
// public role alone never grants access, even when both keys are identical.
export async function consumeSchedulerNonce(
  req: Request,
  client: SupabaseClient,
  rejected?: (reason: string) => void,
) {
  const deny = (reason: string) => {
    rejected?.(reason);
    return false;
  };
  if (req.method !== "POST" || !hasGatewayAnonRole(req)) return deny("invalid-scheduler-role");
  const nonce = req.headers.get("x-paperwork-nonce");
  if (!nonce) return deny("missing-challenge");
  if (!/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(nonce)) {
    return deny("invalid-challenge");
  }
  try {
    const consumed = await monitor(client, "consume", { nonce });
    if (consumed === true) return true;
    return deny(consumed === false ? "expired-or-used-challenge" : "invalid-challenge-response");
  } catch {
    return deny("challenge-store-unavailable");
  }
}

type Status = { reads: number; issue?: string };

export async function beginPaperworkMonitor(context: PaperworkContext) {
  const { supabaseClient: client } = context;
  const organizations = await monitor(client, "organizations");
  if (!Array.isArray(organizations) || !organizations.every(text)) {
    throw new Error("Missing invoice monitoring scope.");
  }
  const states = new Map<string, Status>(organizations.map((org) => [org, { reads: 0 }]));
  async function forEachShop(action: (org: string, state: Status) => Promise<unknown>) {
    const entries = Array.from(states.entries());
    for (let i = 0; i < entries.length; i += 8) {
      await Promise.all(entries.slice(i, i + 8).map(([org, state]) => action(org, state)));
    }
  }
  await forEachShop((org) => monitor(client, "attempt", { org }));
  const failed = (org: string, issue: string) => {
    const state = states.get(org);
    if (state) state.issue = issue;
  };
  const read = (org: string) => {
    const state = states.get(org);
    if (state) state.reads++;
  };

  return {
    read,
    failed,
    async recover() {
      const due = await monitor(client, "due");
      if (!Array.isArray(due)) throw new Error("Missing recovery queue.");
      let recovered = 0;
      let unresolved = 0;
      for (const task of due) {
        if (
          !object(task) || !text(task.org) || !states.has(task.org) || !text(task.id) ||
          !text(task.actor)
        ) {
          unresolved++;
          continue;
        }
        const { id, org, actor } = task;
        let result = "error";
        let detail: string | undefined;
        try {
          const slip = await checkOriginalPaper(context, actor, org, id);
          if (slip.state === "posted") {
            read(org);
            result = "posted";
          } else {
            result = "check";
            detail = text(slip.failure)
              ? slip.failure
              : "The original invoice remains unconfirmed. Check the request here.";
          }
        } catch {
          detail =
            "Check the original account and the employee's billing access before checking this request again.";
        }
        // The request can change while the provider read is in flight. A stale
        // acknowledgement must not stop recovery for the remaining shops.
        const recorded = await monitor(client, "checked", { org, id, result, detail });
        if (detail || recorded !== true) {
          unresolved++;
          failed(org, "At least one original invoice still needs a check.");
        } else {
          recovered++;
        }
      }
      return { recovered, unresolved };
    },
    async finish() {
      await forEachShop((org, state) =>
        state.issue
          ? monitor(client, "attempt", { org, issue: state.issue })
          : monitor(client, "success", { org, reads: state.reads })
      );
    },
  };
}
export type SyncProgress = Pick<
  Awaited<ReturnType<typeof beginPaperworkMonitor>>,
  "read" | "failed"
>;
