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
  return result.data;
}

// The gateway still verifies the JWT. A public key by itself never authorizes
// this service task. Only the database scheduler can mint a short-lived nonce.
export async function consumeSchedulerNonce(
  req: Request,
  client: SupabaseClient,
  expectedAnon: string | undefined,
) {
  const nonce = req.headers.get("x-paperwork-nonce");
  if (
    req.method !== "POST" || !expectedAnon ||
    req.headers.get("Authorization") !== "Bearer " + expectedAnon ||
    !nonce || !/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(nonce)
  ) return false;
  try {
    return (await monitor(client, "consume", { nonce })) === true;
  } catch {
    return false;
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
        ) continue;
        const { id, org, actor } = task;
        let result = "error";
        let detail: string | undefined;
        try {
          const slip = await checkOriginalPaper(context, actor, org, id);
          if (slip.state === "posted") {
            read(org);
            recovered++;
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
        if (detail) {
          unresolved++;
          failed(org, "At least one original invoice still needs a check.");
        }
        await monitor(client, "checked", { org, id, result, detail });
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
