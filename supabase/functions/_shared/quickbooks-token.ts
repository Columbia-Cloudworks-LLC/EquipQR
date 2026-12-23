import type { SupabaseClient } from "npm:@supabase/supabase-js@2.45.0";
import { postIntuitTokenRequest } from "./quickbooks-token-request.ts";

export interface QuickBooksCredential {
  id: string;
  organization_id: string;
  realm_id: string;
  // Present only in the current worker's in-memory batch cache.
  access_token?: string;
  access_token_expires_at: string;
  refresh_token_expires_at: string;
}

export interface RefreshQuickBooksTokenOptions {
  windowMinutes?: 5 | 15;
  returnCredential?: boolean;
  log?: (step: string, details?: Record<string, unknown>) => void;
}

export type RefreshQuickBooksTokenResult =
  | { accessToken: string }
  | { accessToken: string; credential: QuickBooksCredential };

export async function refreshQuickBooksAccessTokenIfNeeded(
  credential: QuickBooksCredential,
  supabaseClient: Pick<SupabaseClient, "rpc">,
  clientId: string,
  clientSecret: string,
  options: RefreshQuickBooksTokenOptions = {},
): Promise<RefreshQuickBooksTokenResult> {
  const window = options.windowMinutes ?? 5;
  const result = (accessToken: string, expires: string, refreshExpires = credential.refresh_token_expires_at) =>
    options.returnCredential
      ? { accessToken, credential: { ...credential, access_token: accessToken,
        access_token_expires_at: expires, refresh_token_expires_at: refreshExpires } }
      : { accessToken };
  if (credential.access_token && Date.parse(credential.access_token_expires_at) > Date.now() + window * 60000) {
    return result(credential.access_token, credential.access_token_expires_at);
  }

  const binding = { p_org: credential.organization_id, p_realm: credential.realm_id };
  const { data: pair, error } = await supabaseClient.rpc("checkout_quickbooks_pair", {
    ...binding, p_id: credential.id, p_window: window,
  });
  if (error || !pair || pair.state === "busy") throw new Error("QuickBooks is busy. Please retry shortly.");
  if (pair.state === "ready" && pair.access) return result(pair.access, pair.expires);
  if (pair.state !== "refresh" || !pair.claim || !pair.refresh) {
    throw new Error("Please reconnect QuickBooks.");
  }
  const claim = { ...binding, p_claim: pair.claim };
  // If a write acknowledgement is lost, the cleanup matches only our claim.
  // It cannot disable an already committed pair or a new authorization.
  let reconnect = true;
  try {
    const { response } = await postIntuitTokenRequest({
      grant_type: "refresh_token", refresh_token: pair.refresh,
    }, clientId, clientSecret);
    if (!response.ok) {
      reconnect = response.status === 400 || response.status === 401;
      throw new Error("Refresh rejected");
    }
    const data = await response.json();
    if (typeof data.access_token !== "string" || !data.access_token ||
        typeof data.refresh_token !== "string" || !data.refresh_token ||
        !Number.isSafeInteger(data.expires_in) || data.expires_in <= 0 ||
        !Number.isSafeInteger(data.x_refresh_token_expires_in) || data.x_refresh_token_expires_in <= 0) {
      throw new Error("Invalid token response");
    }
    const now = Date.now();
    const expires = new Date(now + data.expires_in * 1000).toISOString();
    const refreshExpires = new Date(now + data.x_refresh_token_expires_in * 1000).toISOString();
    const saved = await supabaseClient.rpc("save_quickbooks_pair", {
      ...claim, p_access: data.access_token, p_refresh: data.refresh_token,
      p_access_until: expires, p_refresh_until: refreshExpires, p_scopes: data.scope ?? null,
    });
    if (saved.error || saved.data !== true) throw new Error("Token persistence failed");
    return result(data.access_token, expires, refreshExpires);
  } catch {
    console.error("QuickBooks refresh not confirmed", { connectionId: credential.id, reconnect });
    try {
      const released = await supabaseClient.rpc("release_quickbooks_claim", { ...claim, p_reconnect: reconnect });
      if (released.error) throw new Error();
    } catch {
      console.error("QuickBooks refresh claim could not be released", { connectionId: credential.id });
    }
    throw new Error(reconnect
      ? "Failed to update QuickBooks credentials after refresh: please reconnect QuickBooks."
      : "QuickBooks temporarily unavailable. Please retry shortly.");
  }
}
