import { sendResendEmail } from "../_shared/resend-send-email.ts";

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

/** No requested shop = operator intake. Reject unauthorized sharing explicitly. */
export async function resolveShop(
  requested: unknown,
  userId: string | null,
  isMember: (user: string, shop: string) => Promise<boolean>,
): Promise<string | null | false> {
  if (requested == null) return null;
  if (!userId || typeof requested !== "string" || !uuid.test(requested)) return false;
  return await isMember(userId, requested) ? requested : false;
}

/** Fixed internal recipient, database reference only. No requester data in email. */
export async function notifyPrivacyOwner(
  requestId: string,
  site: string | null,
  apiKey: string | null,
  send = sendResendEmail,
): Promise<"skipped" | "accepted" | "failed"> {
  if (site?.replace(/\/+$/, "") !== "https://equipqr.app") return "skipped";
  if (!apiKey || !uuid.test(requestId)) return "failed";
  try {
    const result = await send({
      apiKey,
      idempotencyKey: "privacy-intake-" + requestId,
      from: "EquipQR <notifications@equipqr.app>",
      to: ["privacy@equipqr.app"],
      subject: "New EquipQR privacy request",
      html: `<p>Review request <strong>${requestId}</strong> in the restricted intake register. Verify identity before responding.</p>`,
    });
    return result.data?.id ? "accepted" : "failed";
  } catch {
    return "failed";
  }
}
