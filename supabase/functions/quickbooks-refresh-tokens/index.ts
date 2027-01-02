// Using Deno.serve (built-in)
import { cleanUpGrants } from "../_shared/quickbooks-connection.ts";
import { refreshQuickBooksAccessTokenIfNeeded } from "../_shared/quickbooks-token.ts";
import { createRedactedLogStep } from "../_shared/redacted-logger.ts";
import { MissingSecretError } from "../_shared/require-secret.ts";
import { reportJobSuccess } from "../_shared/better-stack-heartbeat.ts";
import { type QuickBooksHandler, serveQuickBooksFunction } from "../_shared/quickbooks-serve.ts";
import { authorizeServiceRoleRequest } from "../_shared/service-role-auth.ts";

const FUNCTION_NAME = "quickbooks-refresh-tokens";

const logStep = createRedactedLogStep("QUICKBOOKS-REFRESH-TOKENS");

// Helper function to create unauthorized error responses
const createUnauthorizedResponse = (message: string, corsHeaders: Record<string, string>) => {
  return new Response(JSON.stringify({ 
    success: false,
    error: message
  }), {
    status: 401,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
};

// Intuit OAuth token URL imported from _shared/quickbooks-config.ts

// Refresh tokens that expire within this many minutes
const REFRESH_WINDOW_MINUTES = 15;

// Maximum number of credential refreshes to run concurrently
// Prevents hitting Intuit rate limits when many orgs are connected
const CONCURRENCY_LIMIT = 5;

interface RefreshResult {
  organizationId: string;
  realmId: string;
  success: boolean;
  error?: string;
}

export const handleTokenRefresh: QuickBooksHandler = async ({
  req,
  ctx,
  corsHeaders,
  secrets,
  supabaseClient,
}) => {
  try {
    const { clientId, clientSecret, supabaseServiceKey } = secrets;

    // Service role only (pg_cron via invoke_quickbooks_token_refresh): this
    // endpoint must not be callable by users, to prevent enumeration of all
    // QuickBooks credentials across organizations. Relies on verify_jwt = true.
    const auth = authorizeServiceRoleRequest(req, supabaseServiceKey);
    if (!auth.ok) {
      logStep("ERROR", { message: "Service role authorization failed", reason: auth.reason });
      return createUnauthorizedResponse("Unauthorized: Service role required", corsHeaders);
    }
    logStep("Service role authenticated", { method: auth.method });

    const cleaned = await cleanUpGrants(supabaseClient, secrets).catch(() => false);
    if (!cleaned) logStep("QuickBooks revocation needs retry");

    // Calculate the threshold time for tokens that need refresh
    // Refresh tokens that will expire within the next REFRESH_WINDOW_MINUTES
    const now = new Date();
    const refreshThreshold = new Date(now.getTime() + REFRESH_WINDOW_MINUTES * 60 * 1000);

    logStep("Querying credentials needing refresh", { 
      refreshThreshold: refreshThreshold.toISOString(),
      windowMinutes: REFRESH_WINDOW_MINUTES
    });

    // Query credentials that need refresh
    // Only refresh tokens where:
    // 1. Access token expires within the threshold
    // 2. Refresh token has NOT expired yet
    const { data: credentials, error: queryError } = await supabaseClient
      .from('quickbooks_credentials')
      .select('id, organization_id, realm_id, access_token_expires_at, refresh_token_expires_at, scopes')
      .lt('access_token_expires_at', refreshThreshold.toISOString())
      .gt('refresh_token_expires_at', now.toISOString());

    if (queryError) {
      logStep("Failed to query credentials", { error: queryError.message });
      throw new Error(`Failed to query credentials: ${queryError.message}`);
    }

    if (!credentials || credentials.length === 0) {
      logStep("No credentials need refresh");
      if (cleaned && credentials?.length === 0) await reportJobSuccess(FUNCTION_NAME);
      return new Response(JSON.stringify({ 
        success: true, 
        message: "No tokens need refresh",
        refreshed: 0,
        failed: 0
      }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    logStep(`Found ${credentials.length} credentials needing refresh`);

    // Process credentials in batches to avoid hitting Intuit rate limits
    // Each batch runs in parallel, with a small delay between batches
    const processedResults: RefreshResult[] = [];

    for (let batchStart = 0; batchStart < credentials.length; batchStart += CONCURRENCY_LIMIT) {
      const batch = credentials.slice(batchStart, batchStart + CONCURRENCY_LIMIT);
      logStep(`Processing batch ${Math.floor(batchStart / CONCURRENCY_LIMIT) + 1}`, {
        batchSize: batch.length,
        totalCredentials: credentials.length,
      });

      const batchPromises = batch.map(async (credential): Promise<RefreshResult> => {
        logStep("Refreshing token", { 
          organizationId: credential.organization_id, 
          realmId: credential.realm_id 
        });

        await refreshQuickBooksAccessTokenIfNeeded(credential, supabaseClient, clientId, clientSecret,
          { windowMinutes: REFRESH_WINDOW_MINUTES, log: logStep });
        return { organizationId: credential.organization_id, realmId: credential.realm_id, success: true };
      });

      // Wait for this batch to complete
      const batchResults = await Promise.allSettled(batchPromises);

      for (let i = 0; i < batchResults.length; i++) {
        const result = batchResults[i];
        if (result.status === 'fulfilled') {
          processedResults.push(result.value);
        } else {
          const credential = batch[i];
          const errorMessage = result.reason instanceof Error ? result.reason.message : String(result.reason);
          logStep("Unexpected error processing credential", {
            organizationId: credential.organization_id,
            realmId: credential.realm_id,
            error: errorMessage
          });
          processedResults.push({
            organizationId: credential.organization_id,
            realmId: credential.realm_id,
            success: false,
            error: "An unexpected error occurred while refreshing tokens"
          });
        }
      }

      // Add a small delay between batches to avoid rate limiting
      if (batchStart + CONCURRENCY_LIMIT < credentials.length) {
        await new Promise((r) => setTimeout(r, 500));
      }
    }

    // Summarize results
    const refreshed = processedResults.filter(r => r.success).length;
    const failed = processedResults.filter(r => !r.success).length;

    logStep("Refresh complete", { refreshed, failed, total: credentials.length });
    if (cleaned && failed === 0 && refreshed === credentials.length) await reportJobSuccess(FUNCTION_NAME);

    return new Response(JSON.stringify({ 
      success: true,
      message: `Processed ${credentials.length} credentials`,
      refreshed,
      failed,
      results: processedResults
    }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });

  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    const errorStack = error instanceof Error ? error.stack : undefined;
    if (!(error instanceof MissingSecretError)) {
      logStep("ERROR", { message: errorMessage, stack: errorStack, correlation_id: ctx.correlationId });
    }

    // Return generic error message to prevent information exposure
    return new Response(JSON.stringify({
      success: false,
      error: "An unexpected error occurred while refreshing tokens"
    }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
};

if (import.meta.main) {
  serveQuickBooksFunction(FUNCTION_NAME, logStep, handleTokenRefresh);
}
