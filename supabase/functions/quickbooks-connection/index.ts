import { z } from "https://esm.sh/zod@4.4.3";
import { readBoundedBody } from "../_shared/bounded-body.ts";
import { revokeConnection } from "../_shared/quickbooks-connection.ts";
import { serveQuickBooksFunction, type QuickBooksHandler } from "../_shared/quickbooks-serve.ts";
import { requireAuthenticatedPost } from "../_shared/supabase-clients.ts";
import { createRedactedLogStep } from "../_shared/redacted-logger.ts";

const request = z.object({
  organizationId: z.guid(),
  connectionId: z.guid(),
  action: z.enum(["confirm", "revoke"]),
  clearLinks: z.boolean().default(false),
}).strict();

export const handleConnection: QuickBooksHandler = async ({ req, corsHeaders, secrets, supabaseClient }) => {
  const respond = (result: string, status = 200) => Response.json({ result }, { status, headers: corsHeaders });
  const auth = await requireAuthenticatedPost(req);
  if (auth instanceof Response) return auth;
  let input: z.infer<typeof request>;
  try {
    input = request.parse(JSON.parse(await readBoundedBody(req, 2048)));
  } catch {
    return respond("invalid", 400);
  }
  const { organizationId, connectionId, action, clearLinks } = input;
  const actor = auth.user.id;
  const access = await auth.supabase.rpc("can_user_manage_quickbooks", {
    p_user_id: actor, p_organization_id: organizationId,
  });
  if (access.error || access.data !== true) return respond("forbidden", 403);
  try {
    // Only these service RPCs may transfer a grant in Vault, and each checks the actor again.
    if (action === "confirm") {
      const { data, error } = await supabaseClient.rpc("confirm_quickbooks_company", {
        p_org: organizationId, p_id: connectionId, p_actor: actor, p_clear_links: clearLinks,
      });
      if (error) return respond("unavailable", 503);
      return data === true ? respond("confirmed") : respond("conflict", 409);
    }
    const result = await revokeConnection(supabaseClient, secrets, organizationId, connectionId, actor);
    return respond(result, result === "conflict" ? 409 : result === "pending" ? 202 : 200);
  } catch {
    return respond("unavailable", 503);
  }
};

if (import.meta.main) {
  serveQuickBooksFunction("quickbooks-connection", createRedactedLogStep("QUICKBOOKS-CONNECTION"), handleConnection);
}
