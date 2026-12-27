/**
 * Public quick form edge function (#1184).
 *
 * Public endpoint (no Supabase session required): callers authenticate with the
 * per-form QR token. CAPTCHA and rate limits apply on submit. Same contract as
 * the operator-check-in function, but forms are standalone org objects with no
 * equipment or team linkage.
 */

import {
  createAdminSupabaseClient,
  createErrorResponse,
  createJsonResponse,
  createUserSupabaseClient,
  handleCorsPreflightIfNeeded,
  withCorrelationId,
} from "../_shared/supabase-clients.ts";
import { hashToken, normalizeTextValue } from "../_shared/operator-checklist-validation.ts";
import {
  buildQuickFormFieldValues,
  parseQuickFormData,
  validateQuickFormValues,
} from "../_shared/quick-form-validation.ts";
import { quickFormLocationAllowed, requireQuickFormToken } from "../_shared/quick-form-public-auth.ts";
import { isTurnstileRequired, verifyTurnstile } from "../_shared/turnstile-gate.ts";

/** Public endpoint: Supabase session auth is intentionally omitted; access is gated by the form token hash. */

interface LoadRequest {
  action: "load";
  token: string;
}

interface SubmitRequest {
  action: "submit";
  revision: string;
  token: string;
  fieldValues: Record<string, unknown>;
  clientTimezone?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  captchaToken?: string;
  requestFingerprint?: string | null;
}

type QuickFormRequest = LoadRequest | SubmitRequest;

Deno.serve(withCorrelationId(async (req, _ctx) => {
  const corsResponse = handleCorsPreflightIfNeeded(req);
  if (corsResponse) return corsResponse;

  if (req.method !== "POST") {
    return createErrorResponse("Method not allowed", 405, { req });
  }

  let body: QuickFormRequest;
  try {
    body = await req.json();
  } catch {
    return createErrorResponse("Invalid JSON body", 400, { req });
  }

  if (!body?.action || !body.token || typeof body.token !== "string") {
    return createErrorResponse("Missing action or token", 400, { req });
  }

  const supabase = createUserSupabaseClient(req);
  const tokenAuth = await requireQuickFormToken(supabase, body.token);
  if (!tokenAuth.ok) {
    return createErrorResponse(tokenAuth.error, tokenAuth.status, { req });
  }

  const form = tokenAuth.form;
  const tokenHash = tokenAuth.tokenHash;
  const formData = parseQuickFormData(form.form_data);
  // Re-check on both load and submit in case the shop opted out in between.
  // The only privileged read is scoped to the organization from the verified token.
  const collectLocation = formData.collectLocation === true &&
    await quickFormLocationAllowed(createAdminSupabaseClient(), form);

  const formSnapshot = {
    id: form.id,
    name: form.name,
    description: form.description,
    fields: formData.fields,
    collectLocation,
  };

  const revision = await hashToken(JSON.stringify([form.organization_name, formSnapshot]));

  if (body.action === "load") {
    return createJsonResponse({
      revision,
      form: { ...formSnapshot, organizationName: form.organization_name },
      captchaRequired: isTurnstileRequired(),
    }, 200, { req });
  }

  if (body.action !== "submit") {
    return createErrorResponse("Unsupported action", 400, { req });
  }

  if (body.revision !== revision) {
    return createErrorResponse("Form is not available", 412, { req });
  }
  if (!body.fieldValues || typeof body.fieldValues !== "object" || Array.isArray(body.fieldValues)) {
    return createErrorResponse("Required fields missing", 400, { req });
  }

  const captchaOk = await verifyTurnstile(body.captchaToken, "quick_form");
  if (!captchaOk) {
    return createErrorResponse("CAPTCHA verification failed", 403, { req });
  }

  const validation = validateQuickFormValues(formData.fields, body.fieldValues ?? {});
  if (!validation.isComplete) {
    return createErrorResponse("Required fields missing", 400, { req });
  }

  const submittedAt = new Date().toISOString();
  const fieldValues = buildQuickFormFieldValues(formData.fields, body.fieldValues ?? {});

  const clientContext: Record<string, unknown> = {
    submitted_timestamp: submittedAt,
    browser_timezone: normalizeTextValue(body.clientTimezone, 100),
  };
  if (
    collectLocation &&
    typeof body.latitude === "number" &&
    typeof body.longitude === "number" &&
    Number.isFinite(body.latitude) &&
    Number.isFinite(body.longitude) &&
    Math.abs(body.latitude) <= 90 && Math.abs(body.longitude) <= 180
  ) {
    clientContext.gps = { latitude: body.latitude, longitude: body.longitude };
  }

  const { data: inserted, error: insertError } = await createAdminSupabaseClient().rpc(
    "submit_quick_form_public",
    {
      p_token_hash: tokenHash,
      p_field_values: fieldValues,
      p_client_context: clientContext,
      p_form_snapshot: formSnapshot,
      p_request_fingerprint:
        typeof body.requestFingerprint === "string"
          ? body.requestFingerprint.slice(0, 128)
          : null,
    },
  );

  if (insertError) {
    console.error("[QUICK-FORM] insert failed:", insertError.message);
    if (insertError.message.includes("Too many submissions") || insertError.message.includes("Please wait before submitting")) {
      return createErrorResponse("Too many submissions. Please try again later.", 429, { req });
    }
    if (insertError.message.includes("not available")) {
      return createErrorResponse("Form is not available", 404, { req });
    }
    return createErrorResponse("Unable to save submission", 500, { req });
  }

  const insertedRow = inserted as { id?: string; submitted_at?: string } | null;
  if (!insertedRow?.id) {
    return createErrorResponse("Unable to save submission", 500, { req });
  }

  return createJsonResponse({
    success: true,
    submissionId: insertedRow.id,
    submittedAt: insertedRow.submitted_at,
  }, 200, { req });
}));
