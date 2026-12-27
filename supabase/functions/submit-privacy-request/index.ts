/**
 * Submit Privacy Request Edge Function
 *
 * Public endpoint (no auth required) for CCPA/CPRA Data Subject Requests.
 * Authenticated users may also call this; if a valid JWT is present the
 * request is linked to their user_id automatically.
 *
 * Abuse controls:
 *   - Turnstile verification bound to the privacy request form
 *   - Per-email rate limiting (max 3 requests per email per 24 hours)
 *   - Duplicate suppression (same email + type within 1 hour)
 */

import {
  createAdminSupabaseClient,
  createUserSupabaseClient,
  createErrorResponse,
  createJsonResponse,
  handleCorsPreflightIfNeeded,
  verifyOrgMembership,
  withCorrelationId,
} from "../_shared/supabase-clients.ts";
import { verifyTurnstile } from "../_shared/turnstile-gate.ts";
import { optionalSecret } from "../_shared/require-secret.ts";
import { notifyPrivacyOwner, resolveShop } from "./routing.ts";
import { privacyRequestSizeError } from "../_shared/privacy-request-validation.ts";

const VALID_TYPES = ["access", "deletion", "correction", "opt_out", "limit_use"] as const;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

Deno.serve(withCorrelationId(async (req, _ctx) => {
  const corsResponse = handleCorsPreflightIfNeeded(req);
  if (corsResponse) return corsResponse;

  if (req.method !== "POST") {
    return createErrorResponse("Method not allowed", 405, { req });
  }

  try {
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return createErrorResponse("Invalid request", 400, { req });
    }
    const { name, email, requestType, details, captchaToken } = body as {
      name?: string;
      email?: string;
      requestType?: string;
      details?: string;
      captchaToken?: string;
    };

    if (!name || typeof name !== "string" || name.trim().length === 0) {
      return createErrorResponse("Name is required", 400, { req });
    }
    if (!email || typeof email !== "string" || !EMAIL_RE.test(email)) {
      return createErrorResponse("A valid email address is required", 400, { req });
    }
    if (
      !requestType ||
      !VALID_TYPES.includes(requestType as typeof VALID_TYPES[number])
    ) {
      return createErrorResponse("Invalid request type", 400, { req });
    }

    if (details !== undefined && typeof details !== "string") {
      return createErrorResponse("Invalid details", 400, { req });
    }
    const sizeError = privacyRequestSizeError(name, details);
    if (sizeError) {
      return createErrorResponse(sizeError, 400, { req });
    }

    if (!await verifyTurnstile(captchaToken, "privacy_request")) {
      return createErrorResponse("CAPTCHA verification failed", 400, { req });
    }

    const normalizedEmail = email.trim().toLowerCase();

    let userId: string | null = null;
    try {
      const userClient = createUserSupabaseClient(req);
      const authHeader = req.headers.get("Authorization");
      if (authHeader) {
        const parts = authHeader.trim().split(/\s+/);
        if (parts.length === 2 && parts[0]?.toLowerCase() === "bearer" && parts[1]) {
          const { data: { user } } = await userClient.auth.getUser(parts[1]);
          if (user) {
            userId = user.id;
          }
        }
      }
    } catch {
      // No auth is fine — this is a public endpoint
    }

    // CAPTCHA-gated public intake. Only a verified member can opt into a
    // tenant queue. Unscoped requests stay private to the privacy operator.
    const admin = createAdminSupabaseClient();
    const organizationId = await resolveShop(body.organizationId, userId, async (user, shop) =>
      (await verifyOrgMembership(admin, user, shop)).isMember
    );
    if (organizationId === false) {
      return createErrorResponse("Forbidden", 403, { req });
    }

    const { data, error } = await admin.rpc("submit_privacy_intake", {
      p_email: normalizedEmail,
      p_name: name.trim(),
      p_type: requestType,
      p_details: details?.trim() || null,
      p_user_id: userId,
      p_organization_id: organizationId,
    });
    if (data?.limited) {
      return createErrorResponse("Rate limit exceeded. Maximum 3 privacy requests per 24 hours", 429, { req });
    }
    if (data?.forbidden) {
      return createErrorResponse("Forbidden", 403, { req });
    }
    if (error || !data?.id) {
      console.error("[PRIVACY-REQUEST] Intake failed:", error?.code);
      return createErrorResponse("Failed to submit privacy request", 500, { req });
    }

    // Receipt is authoritative even if the internal alert fails. The operator
    // also checks the unscoped queue directly as described in the runbook.
    const alert = await notifyPrivacyOwner(
      data.id, optionalSecret("PUBLIC_SITE_URL"), optionalSecret("RESEND_API_KEY"),
    );
    if (alert === "failed") console.error("[PRIVACY-REQUEST] Operator alert unavailable");

    return createJsonResponse({
      success: true,
      requestId: data.id,
      dueDate: data.due_at,
      message: "Your privacy request has been received. We will respond within 45 calendar days.",
    }, 200, { req });
  } catch {
    console.error("[PRIVACY-REQUEST] Request processing failed");
    return createErrorResponse("Failed to submit privacy request", 500, { req });
  }
}));
