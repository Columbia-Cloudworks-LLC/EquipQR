import { isStablePreview, resolvePublicSiteUrl } from "./public-site-url.ts";

/** A preview project must never send through the live domain or link to production. */
export function invitationSite(site = resolvePublicSiteUrl(), project = Deno.env.get("SUPABASE_URL")) {
  const origin = new URL(site).origin;
  if (isStablePreview(origin, project)) {
    return { origin: "https://preview.equipqr.app", from: "EquipQR <invite@preview.equipqr.app>" };
  }
  if (origin !== "https://equipqr.app" && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) {
    throw new Error("Unrecognized invitation site");
  }
  return { origin, from: origin === "https://equipqr.app" ? "EquipQR <invite@equipqr.app>" : "EquipQR <invite@preview.equipqr.app>" };
}
