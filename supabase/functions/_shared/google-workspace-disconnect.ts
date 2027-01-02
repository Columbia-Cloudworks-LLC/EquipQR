import type { SupabaseClient } from "npm:@supabase/supabase-js@2.45.0";

/** Only a verified, current Google event may disconnect a linked workspace. */
export async function disconnectGoogleWorkspaceForOrganization(
  client: SupabaseClient,
  organizationId: string,
  event: { jti: string; iat: number },
): Promise<boolean> {
  const { data, error } = await client.rpc("apply_google_revocation", {
    p_org: organizationId, p_event: event.jti, p_issued: event.iat,
  });
  if (error) throw new Error(`Failed to disconnect Google Workspace: ${error.message}`);
  return data === true;
}
