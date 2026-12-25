import type { SupabaseClient } from "npm:@supabase/supabase-js@2.45.0";

export async function requestDigest(value: unknown): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(hash, (b) => b.toString(16).padStart(2,"0")).join("");
}

/**
 * Only service clients can acquire delivery claims. A provider timeout may
 * mean the request succeeded. Never expire or resend an ambiguous claim.
 */
export async function claimDelivery(
  client: SupabaseClient, kind: string, scope: string, actor: string,
  key: string, payload: unknown,
) {
  const fingerprint = await requestDigest(payload);
  const where = { kind, scope_id: scope, actor_id: actor, request_key: key };
  const { error } = await client.from("mutation_receipts").insert({ ...where, fingerprint });
  if (error) {
    if (error.code !== "23505") throw error;
    const { data, error: lookup } = await client.from("mutation_receipts")
      .select("fingerprint,result").match(where).single();
    if (lookup) throw lookup;
    if (data.fingerprint !== fingerprint) throw new Error("Request ID reused for different data");
    return { acquired: false as const, prior: data.result as Record<string, unknown> };
  }
  return {
    acquired: true as const,
    async finish(result: Record<string, unknown>) {
      const { error } = await client.from("mutation_receipts").update({ result }).match(where);
      if (error) throw error;
    },
    // Use only before dispatch or on an explicit provider rejection.
    async release() {
      const { error } = await client.from("mutation_receipts").delete().match(where);
      if (error) throw error;
    },
  };
}
