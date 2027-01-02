import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import { createClient } from "npm:@supabase/supabase-js@2.45.0";
import { googleApiFetch } from "./google-api-retry.ts";
import { googleCreate, googleCreationError } from "./google-create.ts";
import { syncInvoiceToQuickBooks } from "../quickbooks-export-invoice/qbo-invoice-sync.ts";
import { loadWorkOrderExportContext } from "../quickbooks-export-invoice/qbo-export-context.ts";
import { repairConfirmedInvoices } from "../quickbooks-export-invoice/work-order-invoice-mirror.ts";
import { flushFileRemovals } from "../queue-worker/index.ts";

function fixture() {
  let receipt: Record<string, unknown> | undefined;
  const state = { pendingError: false, mirrorError: false, repairs: 0, releases: 0, claims: 0, line: "" };
  const client = createClient("http://fixture.invalid", "test", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async (input, init) => {
      const request = new Request(input, init);
      const url = new URL(request.url);
      const table = url.pathname.split("/").at(-1);
      const json = Response.json;
      const fail = () => json({ message: "fixture error" }, { status: 400 });
      if (table === "invoice_snapshot") return fail();
      if (table === "quickbooks_export_logs") {
        if (request.method === "POST") return state.pendingError ? fail() : json({ id: "log1" });
        return json([]);
      }
      if (table === "mutation_receipts") {
        if (request.method === "POST") {
          if (receipt) return json({code: "23505"}, {status: 409});
          receipt = await request.json();
          state.claims++;
        } else if (request.method === "DELETE") {
          state.releases++;
          receipt = undefined;
        } else if (request.method === "PATCH") {
          const {result} = await request.json();
          if (receipt) receipt.result = result;
          state.line = result.data?.details?.qb_line_ids?.labor;
        } else if (url.searchParams.has("result->>state")) {
          return json(receipt && !state.repairs && state.line ? [receipt] : []);
        } else return json(receipt);
      }
      if (table === "finish_invoice_mirror") {
        if (state.mirrorError) return fail();
        state.repairs++;
        return json(true);
      }
      return new Response(null, {status: 204});
    } },
  });
  return { client, state };
}

Deno.test("B1 incomplete context prevents dispatch", async () => {
  const {client, state} = fixture();
  await assertRejects(() => loadWorkOrderExportContext(client, "job", "shop"));
  assertEquals(state.claims, 0);
});

for (const failure of ["log", "prepare", "timeout", "mirror"]) {
  Deno.test("B2/B3 preserves one provider write across " + failure, async () => {
    const {client, state} = fixture();
    state.pendingError = failure === "log";
    state.mirrorError = failure === "mirror";
    let first = true;
    let posts = 0;
    const prior = globalThis.fetch;
    globalThis.fetch = async () => {
      posts++;
      if (failure === "timeout") throw new Error("Response lost");
      return Response.json({ Invoice: { Id: "inv", SyncToken: "0", TotalAmt: 225, Balance: 225,
        Line: [{ Id: "7", DetailType: "SalesItemLineDetail" }] } });
    };
    const send = () => syncInvoiceToQuickBooks(client, () => {}, {
      req: new Request("http://fixture.invalid"), userId: "user", workOrderId: "job", organizationId: "shop",
      realmId: "realm", accessToken: "fixture",
      customerMapping: { quickbooks_customer_id: "1", display_name: "Test", customer_account_id: null,
        cached_is_tax_exempt: null, tax_status_synced_at: null },
      confirmation: { existing_invoice_id: null, existing_sync_token: null, source_fingerprint: "fingerprint",
        invoice_date: "2026-10-01", due_date: "2026-10-02", payment_term_id: null, service_dates: {} },
      savedDetails: { invoice_date: null, due_date: null, payment_term_id: null, service_dates: {}, qb_line_ids: {} },
      services: [{ key: "labor", amount: 225, description: "Work" }],
      prepare: async () => {
        if (failure === "prepare" && first) throw new Error("Preparation failed");
        return {
          artifacts: { invoiceLines: [], customerMemo: "", privateNote: "", customFields: [] },
          taxState: { verified: true, isTaxExempt: false, source: "quickbooks" },
        };
      },
    });
    try {
      await assertRejects(send);
      first = false;
      state.pendingError = state.mirrorError = false;
      if (failure === "prepare" || failure === "log") {
        assertEquals(posts, 0);
        assertEquals(state.releases, 1);
        assertEquals((await send()).invoiceId, "inv");
      } else {
        await assertRejects(send);
        assertEquals(state.releases, 0);
        if (failure === "mirror") {
          assertEquals(state.line, "7");
          await repairConfirmedInvoices(client);
          await repairConfirmedInvoices(client);
          assertEquals(state.repairs, 1);
        }
      }
      assertEquals(posts, 1);
    } finally { globalThis.fetch = prior; }
  });
}

Deno.test("G1 an unconfirmed Google creation remains pending after a dropped response", async () => {
  const {client, state} = fixture();
  const previous = globalThis.fetch;
  let created = 0;
  globalThis.fetch = async () => { created++; throw new Error("Lost response"); };
  try {
    const submit = () => googleCreate(client, "shop", "user", ["sheets", "job"], () =>
      googleApiFetch("https://fixture.invalid", { method: "POST" }), () => "id");
    await assertRejects(submit);
    await assertRejects(submit, Error, "awaiting confirmation");
    assertEquals([created, state.claims, state.releases], [1, 1, 0]);
  } finally { globalThis.fetch = previous; }
});

Deno.test("G1 releases an explicit Google rejection but holds an ambiguous 503", async () => {
  for (const status of [403, 503]) {
    const {client, state} = fixture();
    const send = () => googleCreate(client, "shop", "user", ["doc", "job"], async () => {
      throw googleCreationError(status, new Error("File could not be created"));
    }, () => "id");
    await assertRejects(send);
    await assertRejects(send);
    assertEquals(state.claims, status === 403 ? 2 : 1);
    assertEquals(state.releases, status === 403 ? 2 : 0);
  }
});

Deno.test("D3 storage outage keeps files for a subsequent drain", async () => {
  const rows = [{ bucket: "work-order-images", path: "u/job/photo" }];
  let attempts = 0;
  const client = createClient("http://fixture.invalid", "test", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async (input, init) => {
      const request = new Request(input, init);
      if (request.url.includes("/storage/")) {
        if (request.method === "POST") return Response.json(attempts === 2 ? [{ name: "photo" }] : []);
        attempts++;
        return attempts === 1 ? Response.json({message:"offline"},{status:503}) : Response.json([]);
      }
      if (request.method === "DELETE") rows.pop();
      return Response.json(rows);
    } },
  });
  await flushFileRemovals(client);
  assertEquals(rows.length, 1);
  await flushFileRemovals(client);
  assertEquals(rows.length, 1); // 200 but no matching deletion and the file still exists
  await flushFileRemovals(client);
  assertEquals(rows.length, 0);
});
