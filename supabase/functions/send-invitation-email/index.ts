/**
 * Send Invitation Email Edge Function
 *
 * Sends an invitation email to a user being invited to an organization.
 * Requires authenticated user (verify_jwt=true in config.toml).
 * Verifies the caller has permission to invite users to the organization.
 *
 * Ordering contract (intentional, depended on by smoke tests):
 *   1. CORS preflight
 *   2. Load required secret (RESEND_API_KEY) — fails 500 if missing
 *   3. Authenticate the caller (requireAuthenticatedPost) — fails 401 if no user JWT
 *   4. Validate invitation access and send email
 */

import { invitationSite } from "../_shared/invitation-sender.ts";
import { sendResendEmail } from "../_shared/resend-send-email.ts";
import {
  requireAuthenticatedPost,
  verifyOrgAdmin,
  createAdminSupabaseClient,
  createErrorResponse,
  createJsonResponse,
  handleCorsPreflightIfNeeded,
  withCorrelationId,
  type RequestContext,
} from "../_shared/supabase-clients.ts";
import { MissingSecretError, requireSecret } from "../_shared/require-secret.ts";

import { z } from "https://esm.sh/zod@4.4.3";
import { readBoundedBody } from "../_shared/bounded-body.ts";

const FUNCTION_NAME = "send-invitation-email";

export const requestSchema = z.object({ invitationId: z.guid() });
export const deliverySchema = z.object({
  state: z.literal("claimed"), deliveryId: z.guid(), email: z.email().max(320),
  role: z.enum(["admin", "member"]), organizationName: z.string().min(1).max(256),
  inviterName: z.string().max(256), message: z.string().max(2000).nullish(),
  token: z.guid(), logo: z.string().max(4096).nullish(),
});

// HTML escape function to prevent XSS in email templates
const escapeHtml = (unsafe: string): string => {
  return unsafe
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
};

export function sanitizeSubjectOrganizationName(organizationName: string): string {
  const sanitized = organizationName
    .replace(/[\r\n\t\v\f\x00-\x1F\x7F]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
  return sanitized.length > 0 ? sanitized : "your organization";
}

export function buildInvitationEmailSubject(organizationName: string): string {
  return `You're invited to join ${sanitizeSubjectOrganizationName(organizationName)} on EquipQR`;
}

type SendInvitationEmailFn = typeof sendResendEmail;

export async function deliverInvitationEmail(
  params: {
    req: Request;
    resendApiKey: string;
    email: string;
    organizationName: string;
    emailHtml: string;
    invitationId: string;
    deliveryId: string;
    correlationId: string;
  },
  sendEmail: SendInvitationEmailFn = sendResendEmail,
): Promise<Response> {
  const responseOpts = { req: params.req };

  const log = (outcome: string) => console.log(JSON.stringify({
    outcome, invitationId: params.invitationId, correlationId: params.correlationId,
  }));

  const emailResponse = await sendEmail({
    apiKey: params.resendApiKey,
    idempotencyKey: "invitation/" + params.deliveryId,
    from: invitationSite().from,
    to: [params.email],
    subject: buildInvitationEmailSubject(params.organizationName),
    html: params.emailHtml,
  });

  if (emailResponse.error || !emailResponse.data?.id) {
    log("Resend API rejected send");
    return createErrorResponse("Failed to send invitation email", 500, responseOpts);
  }

  log("Email sent successfully");

  return createJsonResponse({
    success: true,
    emailId: emailResponse.data?.id,
  }, 200, responseOpts);
}

async function handle(req: Request, _ctx: RequestContext): Promise<Response> {
  const corsResponse = handleCorsPreflightIfNeeded(req);
  if (corsResponse) return corsResponse;

  try {


    const resendApiKey = requireSecret("RESEND_API_KEY", {
      functionName: FUNCTION_NAME,
    });

    const authContext = await requireAuthenticatedPost(req);
    if (authContext instanceof Response) {
      return authContext;
    }
    const { supabase, user } = authContext;
    let invitationId: string;
    try {
      // Older clients may still include presentation fields. Discard all of them.
      invitationId = requestSchema.parse(JSON.parse(await readBoundedBody(req, 16384))).invitationId;
    } catch {
      return createErrorResponse("Invalid invitation", 400, { req });
    }
    const { data: visible } = await supabase.from("organization_invitations")
      .select("organization_id").eq("id", invitationId).maybeSingle();
    if (!visible || !await verifyOrgAdmin(supabase, user.id, visible.organization_id)) {
      return createErrorResponse("Forbidden", 403, { req });
    }
    const admin = createAdminSupabaseClient();
    const { data: claimed, error } = await admin.rpc("claim_invitation_delivery", {
      p_id: invitationId, p_actor: user.id, p_org: visible.organization_id,
    });
    if (error || !claimed) return createErrorResponse("Invitation not found", 404, { req });
    if (claimed.state === "sent") return createJsonResponse({ success: true }, 200, { req });
    if (claimed.state === "busy" || claimed.state === "limited") {
      return createErrorResponse("Too many requests", 429, { req });
    }
    const parsed = deliverySchema.safeParse(claimed);
    if (!parsed.success) return createErrorResponse("Invalid invitation", 400, { req });
    const { organizationName, inviterName, role, email, message, logo, token, deliveryId } = parsed.data;
    const organizationId = visible.organization_id;
    async function record(outcome: "failed" | "accepted" | "in_app", providerId?: string) {
      const { error: recordError } = await admin.from("invitation_deliveries")
        .update({ outcome, provider_id: providerId, sent_at: outcome === "failed" ? null : new Date().toISOString() })
        .eq("id", deliveryId).eq("organization_id", organizationId)
        .eq("invitation_id", invitationId).select("id").single();
      if (recordError) throw new Error("Could not record invitation outcome");
    }
    if (email.toLowerCase().endsWith(".test")) {
      await record("in_app");
      return createJsonResponse({ success: true, inApp: true }, 200, { req });
    }
    const organizationLogo = logo?.startsWith("https://") ? escapeHtml(logo) : undefined;
    const safeOrganizationName = escapeHtml(organizationName);
    const safeInviterName = escapeHtml(inviterName);
    const safeRole = escapeHtml(role);
    const safeMessage = message ? escapeHtml(message) : undefined;

    const baseUrl = invitationSite().origin;
    const invitationUrl = `${baseUrl}/invitation/${token}`;

    // Construct absolute URLs for logos
    // Use purple medium logo (preferred branding that works on any background)
    const equipQRLogoUrl = `${baseUrl}/images/brand/icons/EquipQR-Icon-Purple-Medium.png`;

    // Create email HTML content
    const emailHtml = `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Roboto', 'Oxygen', 'Ubuntu', 'Cantarell', 'Fira Sans', 'Droid Sans', 'Helvetica Neue', sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
        <!-- EquipQR Logo Section -->
        <div style="text-align: center; margin-bottom: 16px; padding: 12px 0;">
          <img src="${equipQRLogoUrl}" alt="EquipQR Logo" style="width: 100px; height: auto; display: block; margin: 0 auto;" />
        </div>
        
        <div style="text-align: center; margin-bottom: 32px;">
          <h1 style="color: #1a1a1a; font-size: 28px; font-weight: bold; margin: 0;">EquipQR</h1>
          <p style="color: #666; font-size: 16px; margin: 8px 0 0 0;">Fleet Equipment Management</p>
        </div>
        
        <div style="background: #f8f9fa; border-radius: 8px; padding: 24px; margin-bottom: 24px;">
          ${
            organizationLogo
              ? `
          <!-- Organization Logo -->
          <div style="text-align: center; margin-bottom: 16px;">
            <img src="${organizationLogo}" alt="${safeOrganizationName} Logo" style="height: 56px; width: auto; display: block; margin: 0 auto;" />
          </div>
          `
              : ""
          }
          <h2 style="color: #1a1a1a; font-size: 24px; margin: 0 0 16px 0;">You're invited to join ${safeOrganizationName}</h2>
          <p style="color: #666; font-size: 16px; margin: 0 0 16px 0;">
            ${safeInviterName} has invited you to join their organization as a <strong>${safeRole}</strong> on EquipQR.
          </p>
          ${
            safeMessage
              ? `
            <div style="background: white; border-left: 4px solid #2563eb; padding: 16px; margin: 16px 0; border-radius: 4px;">
              <p style="color: #374151; font-style: italic; margin: 0;">"${safeMessage}"</p>
            </div>
          `
              : ""
          }
        </div>

        <div style="text-align: center; margin: 32px 0;">
          <a href="${invitationUrl}" 
             style="background: #2563eb; color: white; padding: 12px 32px; text-decoration: none; border-radius: 6px; font-weight: 600; display: inline-block;">
            Accept Invitation
          </a>
        </div>

        <div style="background: #f1f5f9; border-radius: 6px; padding: 16px; margin: 24px 0;">
          <h3 style="color: #374151; font-size: 16px; margin: 0 0 8px 0;">What you'll get access to:</h3>
          <ul style="color: #6b7280; margin: 0; padding-left: 20px;">
            <li>Equipment tracking and management</li>
            <li>Work order creation and tracking</li>
            <li>Team collaboration tools</li>
            <li>QR code scanning for equipment</li>
          </ul>
        </div>

        <hr style="border: none; border-top: 1px solid #e5e7eb; margin: 32px 0;">
        
        <div style="text-align: center;">
          <p style="color: #9ca3af; font-size: 14px; margin: 0 0 8px 0;">
            If you can't click the button above, copy and paste this link into your browser:
          </p>
          <p style="color: #6b7280; font-size: 12px; word-break: break-all; margin: 0;">
            ${invitationUrl}
          </p>
        </div>

        <div style="text-align: center; margin-top: 32px; padding-top: 24px; border-top: 1px solid #e5e7eb;">
          <p style="color: #9ca3af; font-size: 12px; margin: 0;">
            This invitation will expire in 7 days. If you didn't expect this invitation, you can safely ignore this email.
          </p>
        </div>
      </div>
    `;

    // Send the email
    const response = await deliverInvitationEmail({
      deliveryId, correlationId: _ctx.correlationId,
      req,
      resendApiKey,
      email,
      organizationName,
      emailHtml,
      invitationId,
    }).catch(() => createErrorResponse("Failed to send invitation email", 502, { req }));
    if (response.ok) {
      const result = await response.clone().json();
      await record("accepted", result.emailId);
    } else {
      await record("failed");
    }
    return response;
  } catch (error: unknown) {
    if (error instanceof MissingSecretError) {
      return createErrorResponse(error, 500, { req });
    }
    console.error(JSON.stringify({ correlationId: _ctx.correlationId, outcome: "invitation_failed" }));
    // Return generic message to client - never expose error.message directly
    return createErrorResponse("Failed to send invitation email", 500, { req });
  }
}

export const __testables = {
  handle,
  deliverInvitationEmail,
  buildInvitationEmailSubject,
  sanitizeSubjectOrganizationName,
};

Deno.serve(withCorrelationId(handle));
