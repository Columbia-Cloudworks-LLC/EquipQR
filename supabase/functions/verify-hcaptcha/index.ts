import {
  createErrorResponse,
  handleCorsPreflightIfNeeded,
  withCorrelationId,
} from "../_shared/supabase-clients.ts";

// Retire the old public verifier in place. Deploys do not prune remote functions.
// Verification now happens only in the handler consuming each single-use token.
Deno.serve(withCorrelationId(async (req) => {
  const preflight = handleCorsPreflightIfNeeded(req);
  if (preflight) return preflight;
  return createErrorResponse("This endpoint has been retired.", 410, { req });
}));
