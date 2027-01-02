import type { SupabaseClient } from "npm:@supabase/supabase-js@2.45.0";
import { PRIVACY_VERSION_HASH, TERMS_VERSION_HASH } from "../_shared/legal-policy-versions.ts";

// A name-based UUIDv8 lets concurrent requests use the existing primary key.
// Each new policy pair gets its own record. A retry preserves the first evidence.
async function acceptanceId(userId: string): Promise<string> {
  const name = JSON.stringify(["equipqr-terms", userId, TERMS_VERSION_HASH, PRIVACY_VERSION_HASH]);
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(name));
  const bytes = new Uint8Array(hash, 0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x80;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export async function saveAcceptance(admin: SupabaseClient, userId: string, ip: string, userAgent: string) {
  return await admin.from("terms_acceptances").upsert({
    id: await acceptanceId(userId),
    user_id: userId,
    accepted_at: new Date().toISOString(),
    ip_address: ip,
    user_agent: userAgent,
    terms_version_hash: TERMS_VERSION_HASH,
    privacy_version_hash: PRIVACY_VERSION_HASH,
  }, { onConflict: "id", ignoreDuplicates: true });
}
