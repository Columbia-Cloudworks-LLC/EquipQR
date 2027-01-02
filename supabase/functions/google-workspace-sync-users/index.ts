import { isReconcileRpcSchemaDriftError } from "./gw-sync-reconcile.ts";
import { authorizeOrgOperation } from "../_shared/org-authority.ts";
import { getCorsHeaders } from "../_shared/cors.ts";
import {
  createErrorResponse,
  createJsonResponse,
  withCorrelationId,
  requireAuthenticatedPost,
} from "../_shared/supabase-clients.ts";
import { GoogleWorkspaceTokenError } from "../_shared/google-workspace-token.ts";
import {
  getGoogleAccessTokenOrError,
  GOOGLE_TOKEN_ERROR_STATUS,
} from "../_shared/google-workspace-token-response.ts";
import { MissingSecretError } from "../_shared/require-secret.ts";
import { googleApiFetch } from "../_shared/google-api-retry.ts";
import { readBoundedBody } from "../_shared/bounded-body.ts";
import { syncRequest, directorySnapshot } from "./snapshot.ts";

const USERS_URL = "https://admin.googleapis.com/admin/directory/v1/users";

const logStep = (step: string, details?: Record<string, unknown>) => {
  const detailsStr = details ? ` - ${JSON.stringify(details)}` : "";
  console.log(`[GOOGLE-WORKSPACE-SYNC] ${step}${detailsStr}`);
};

function buildDirectoryUrl(domain: string, pageToken?: string): string {
  const params = new URLSearchParams({
    fields: "nextPageToken,users(id,primaryEmail,name,suspended,orgUnitPath)",
    maxResults: "500",
    orderBy: "email",
    domain,
  });

  if (pageToken) {
    params.set("pageToken", pageToken);
  }

  return `${USERS_URL}?${params.toString()}`;
}

Deno.serve(withCorrelationId(async (req, _ctx) => {
  const corsHeaders = getCorsHeaders(req);
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const authContext = await requireAuthenticatedPost(req);
    if (authContext instanceof Response) {
      return authContext;
    }


    let organizationId: string;
    try {
      organizationId = syncRequest.parse(JSON.parse(await readBoundedBody(req, 4096))).organizationId;
    } catch {
      return createErrorResponse("Invalid request body", 400, { req });
    }

    const access = await authorizeOrgOperation(authContext, organizationId, "sync-directory");
    if (!access) {
      return createErrorResponse("Only organization administrators can sync Workspace users", 403, { req });
    }
    const { adminClient, actor } = access;
    const run = await adminClient.rpc("begin_directory_run", { p_org: organizationId, p_actor: actor });
    if (run.error) return createErrorResponse("Directory unavailable", 503, { req });
    if (!run.data) return createErrorResponse("Directory sync is unavailable or already running", 429, { req });

    // Get a valid Google Workspace access token using the shared helper.
    // This handles credential lookup, decryption, token refresh, and expiry updates.
    const tokenResult = await getGoogleAccessTokenOrError(adminClient, organizationId);
    if (tokenResult instanceof GoogleWorkspaceTokenError) {
      logStep("Token error", { code: tokenResult.code, message: tokenResult.message });
      return createErrorResponse(
        tokenResult.message,
        GOOGLE_TOKEN_ERROR_STATUS[tokenResult.code] ?? 500,
        { req },
      );
    }

    const { accessToken, domain } = tokenResult;

    const { users, pagesProcessed } = await directorySnapshot(domain, (cursor, signal) =>
      googleApiFetch(buildDirectoryUrl(domain, cursor), {
        headers: { Authorization: 'Bearer ' + accessToken }, signal,
      }, { label: "directory-sync" }));
    const { data: reconcile, error } = await adminClient.rpc("finish_directory_run", {
      p_run: run.data, p_actor: actor, p_org: organizationId, p_domain: domain, p_users: users,
    });
    if (error || !reconcile) {
      if (error && isReconcileRpcSchemaDriftError(error.message)) {
        logStep("Directory sync requires the current database migration");
      }
      return createErrorResponse("Failed to reconcile directory access", 500, { req });
    }
    const totalUsers = users.length;
    logStep("Sync complete", {
      totalUsers,
      pagesProcessed,
      directoryMarkedSuspended: reconcile.directory_marked_suspended ?? 0,
      membersDeactivated: reconcile.members_deactivated ?? 0,
      claimsRevoked: reconcile.claims_revoked ?? 0,
    });

    return createJsonResponse({
      success: true,
      usersSynced: totalUsers,
      directoryMarkedSuspended: reconcile.directory_marked_suspended ?? 0,
      membersDeactivated: reconcile.members_deactivated ?? 0,
      claimsRevoked: reconcile.claims_revoked ?? 0,
    }, 200, { req });
  } catch (error) {
    if (error instanceof MissingSecretError) {
      return createErrorResponse(error, 500, { req });
    }
    logStep("Directory sync interrupted");
    return createErrorResponse("Unexpected error while syncing Google Workspace users", 500, { req });
  }
}));

