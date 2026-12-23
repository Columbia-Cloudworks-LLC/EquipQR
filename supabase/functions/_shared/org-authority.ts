import {
  type AuthenticatedPostContext,
  createAdminSupabaseClient,
  verifyOrgAdmin,
} from "./supabase-clients.ts";

export const adminOperations = [
  "sync-directory", "list-drive", "manage-drive", "set-destination",
] as const;

type Caller = Pick<AuthenticatedPostContext, "supabase" | "user">;
type Operation = typeof adminOperations[number];

/** Keep construction lazy. In particular, never create the service client to verify the user. */
export async function authorizeOrgOperation(
  caller: Caller,
  organizationId: string,
  operation: Operation,
  verify = verifyOrgAdmin,
  create = createAdminSupabaseClient,
) {
  if (!adminOperations.includes(operation) ||
    typeof organizationId !== "string" ||
    !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(organizationId) ||
    !await verify(caller.supabase, caller.user.id, organizationId)) {
    return null;
  }
  return Object.freeze({ organizationId, actor: caller.user.id, operation, adminClient: create() });
}
