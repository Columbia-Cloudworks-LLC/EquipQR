import { hasGatewayAnonRole } from "../_shared/service-role-auth.ts";

// verify_jwt is required. A gateway role only selects the challenge type.
// The service-only RPC must consume a matching, unexpired challenge before
// returning any work. No request field selects an organization or an action.
export async function schedulerClaim(req: Request, serviceRole: boolean) {
  if (!serviceRole && !hasGatewayAnonRole(req)) return null;
  const { challenge } = await req.json();
  if (typeof challenge !== "string" ||
    !/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(challenge)) return null;

  return { action: serviceRole ? "due" : "due_gateway", challenge };
}
