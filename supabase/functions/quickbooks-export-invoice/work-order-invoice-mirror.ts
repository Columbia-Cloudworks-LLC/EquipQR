import type { SupabaseClient } from "npm:@supabase/supabase-js@2.45.0";

export async function finishInvoice(client: SupabaseClient, org: string, job: string, key: string) {
  const { error } = await client.rpc("finish_invoice_mirror", { p_org: org, p_job: job, p_key: key });
  if (error) throw error;
}

export async function repairConfirmedInvoices(client: SupabaseClient) {
  const { data, error } = await client.from("mutation_receipts")
    .select("scope_id,actor_id,request_key").eq("kind", "qbo").eq("result->>state", "confirmed")
    .order("created_at").limit(50);
  if (error) throw error;
  if (!Array.isArray(data)) throw new Error("Missing invoice mirror scan.");
  let failed = 0;
  for (const row of data) {
    try {
      await finishInvoice(client, row.scope_id, row.actor_id, row.request_key);
    } catch {
      failed++;
    }
  }
  return failed;
}
