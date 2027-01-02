import { optionalSecret } from "./require-secret.ts";

type FormAction = "privacy_request" | "operator_check_in" | "quick_form";

function localRuntime(): boolean {
  // Only a local Supabase CLI stack may run without a verification service.
  const api = optionalSecret("SUPABASE_URL");
  if (!api || optionalSecret("DENO_DEPLOYMENT_ID")) return false;
  try {
    const url = new URL(api);
    return url.protocol === "http:" &&
      ["localhost", "127.0.0.1", "kong", "host.docker.internal"].includes(
        url.hostname,
      );
  } catch {
    return false;
  }
}

export function isTurnstileRequired(): boolean {
  return !localRuntime() || Boolean(optionalSecret("TURNSTILE_SECRET_KEY"));
}

/** One redemption at the protected handler. Never accept a client-selected action or hostname. */
export async function verifyTurnstile(
  token: unknown,
  action: FormAction,
): Promise<boolean> {
  if (!isTurnstileRequired()) return true;
  if (typeof token !== "string" || !token.trim() || token.length > 2048) {
    return false;
  }

  const secret = optionalSecret("TURNSTILE_SECRET_KEY");
  const origin = optionalSecret("PUBLIC_SITE_URL");
  if (!secret || !origin || secret.trim() !== secret) return false;

  try {
    const expected = new URL(origin);
    if (!localRuntime()) {
      if (
        !["https://equipqr.app", "https://preview.equipqr.app"].includes(
          expected.origin,
        )
      ) return false;
      if (/^[123]x0{20}/.test(secret)) return false;
    }
    const result = await fetch(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(10_000),
        body: new URLSearchParams({ secret, response: token }),
      },
    );
    if (!result.ok) return false;
    const data = await result.json();
    return data?.success === true && data.action === action &&
      data.hostname === expected.hostname;
  } catch {
    // Network errors, malformed JSON and timeouts must never authorize a submission.
    return false;
  }
}
