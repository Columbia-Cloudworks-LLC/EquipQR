import type { SupabaseClient } from "npm:@supabase/supabase-js@2.45.0";
import { logStep } from "./qb-oauth-validation.ts";
import type { IntuitTokenResponse } from "./qb-oauth-intuit-api.ts";

export async function verifyOrganization(
  supabaseClient: SupabaseClient,
  organizationId: string,
): Promise<{ id: string; name: string }> {
  const { data: org, error: orgError } = await supabaseClient
    .from("organizations")
    .select("id, name")
    .eq("id", organizationId)
    .single();

  if (orgError || !org) {
    logStep("Organization not found", { organizationId, error: orgError?.message });
    throw new Error("Organization not found");
  }

  logStep("Organization verified", { organizationId, organizationName: org.name });
  return org;
}

export async function storeQuickBooksCredentials(
  supabaseClient: SupabaseClient,
  params: {
    organizationId: string;
    consentId: string;
    realmId: string;
    tokenData: IntuitTokenResponse;
    accessTokenExpiresAt: Date;
    refreshTokenExpiresAt: Date;
    company: string | null;
    environment: "sandbox" | "production";
  },
): Promise<void> {
  const saved = await supabaseClient.rpc("bind_quickbooks_consent", {
    p_org: params.organizationId, p_realm: params.realmId, p_consent: params.consentId,
    p_company: params.company, p_environment: params.environment,
    p_access: params.tokenData.access_token, p_refresh: params.tokenData.refresh_token,
    p_access_until: params.accessTokenExpiresAt.toISOString(),
    p_refresh_until: params.refreshTokenExpiresAt.toISOString(),
    p_scopes: params.tokenData.scope || "com.intuit.quickbooks.accounting",
  });
  if (saved.error || saved.data !== true) {
    throw new Error("Failed to store QuickBooks credentials");
  }

  logStep(params.company ? "Company ready for review" : "Unverified grant queued for revocation", {
    organizationId: params.organizationId,
    realmId: params.realmId,
  });
}
