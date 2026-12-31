import { authorizeServiceRoleRequest } from "../_shared/service-role-auth.ts";
import { requireSecret } from "../_shared/require-secret.ts";
import { createAdminSupabaseClient, withCorrelationId } from "../_shared/supabase-clients.ts";
import { scan, worker } from "../_shared/private-drive.ts";
import { schedulerClaim } from "./scheduler.ts";

// Gateway verification plus a one-use DB challenge. The caller cannot supply
// tenant IDs, Drive IDs or URLs. The DB chooses the next due organizations.
Deno.serve(withCorrelationId(async (req) => {
  if (req.method !== "POST") return new Response(null, { status: 405 });
  const key = requireSecret("SUPABASE_SERVICE_ROLE_KEY", { functionName: "sync-private-drive" });
  try {
    const claim = await schedulerClaim(req, authorizeServiceRoleRequest(req, key).ok);
    if (!claim) return new Response(null, { status: 403 });
    const db = createAdminSupabaseClient();
    const orgs = await worker<string[]>(db, null, claim.action, { challenge: claim.challenge });
    const manuals = await worker<string[]>(db, null, "due", {}, true);
    const results = await Promise.allSettled([
      ...orgs.map(org => scan(db, org)), ...manuals.map(org => scan(db, org, true)),
    ]);
    return Response.json({ failed: results.filter(r => r.status === "rejected").length });
  } catch {
    return new Response(null, { status: 403 });
  }
}));
