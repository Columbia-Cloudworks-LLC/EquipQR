import type { SupabaseClient } from "npm:@supabase/supabase-js@2.45.0";
import { QBO_API_BASE, withMinorVersion } from "./quickbooks-config.ts";

type Client = { clientId: string; clientSecret: string };

export async function getCompanyName(realm: string, access: string): Promise<string> {
  if (!/^[0-9]{1,32}$/.test(realm)) throw new Error("Invalid company ID");
  const response = await fetch(withMinorVersion(`${QBO_API_BASE}/v3/company/${realm}/companyinfo/${realm}`), {
    headers: { Authorization: `Bearer ${access}`, Accept: "application/json" },
    redirect: "error",
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error("QuickBooks company lookup failed");
  }
  const name = (await response.json())?.CompanyInfo?.CompanyName;
  if (typeof name !== "string" || !name.trim() || name.length > 512) throw new Error("Missing company name");
  return name.trim();
}

export async function revokeAtIntuit(client: Client, refresh: string): Promise<boolean> {
  try {
    const response = await fetch("https://developer.api.intuit.com/v2/oauth2/tokens/revoke", {
      method: "POST",
      headers: {
        Authorization: `Basic ${btoa(client.clientId + ":" + client.clientSecret)}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({ token: refresh }),
      redirect: "error",
      signal: AbortSignal.timeout(10000),
    });
    await response.body?.cancel();
    return response.ok;
  } catch {
    return false;
  }
}

export async function revokeConnection(
  admin: SupabaseClient, client: Client, org: string, id: string, actor: string | null,
): Promise<"revoked" | "pending" | "conflict"> {
  // SQL rechecks the actor, target connection and lease while holding the organization lock.
  const start = await admin.rpc("begin_quickbooks_revoke", { p_org: org, p_id: id, p_actor: actor });
  if (start.error) throw new Error("Failed to start disconnect");
  if (!start.data?.claim || !start.data.refresh) return "conflict";
  const success = await revokeAtIntuit(client, start.data.refresh);
  const end = await admin.rpc("finish_quickbooks_revoke", {
    p_id: id, p_claim: start.data.claim, p_success: success,
  });
  return success && !end.error && end.data === true ? "revoked" : "pending";
}

export async function cleanUpGrants(admin: SupabaseClient, client: Client): Promise<boolean> {
  const now = new Date().toISOString();
  const { data, error } = await admin.from("quickbooks_connection_reviews")
    .select("id,organization_id")
    .or(`and(status.eq.review,review_deadline.lte.${now}),and(status.eq.revoking,or(retry_at.is.null,retry_at.lte.${now}))`)
    .order("retry_at", { nullsFirst: true }).limit(5);
  if (error) return false;
  const results = await Promise.allSettled((data ?? []).map((r) =>
    revokeConnection(admin, client, r.organization_id, r.id, null)
  ));
  return results.every((r) => r.status === "fulfilled" && r.value !== "pending");
}
