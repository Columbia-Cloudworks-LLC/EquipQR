import { mirrorClient } from "../_shared/invoice-mirror-test-client.ts";
import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.45.0";
import {
  deriveQuickBooksInvoiceStatus,
  type QuickBooksInvoice,
} from "../quickbooks-export-invoice/qbo-invoice-payload.ts";
import { updateMirroredWorkOrders } from "./mirror-work-orders.ts";
import {
  extractLinkedInvoiceIdsFromPayment,
  fetchPayment,
  type QuickBooksPayment,
} from "./payment-linked-invoices.ts";
import { __syncTestables } from "./index.ts";

const {
  refreshTokenIfNeeded,
  claimInvoiceEvents,
  EVENT_BATCH_SIZE,
  markEvent,
  processInvoiceEvents,
  fetchInvoice,
  handleDeletedQuickBooksInvoice,
} = __syncTestables;

/** Capture the organization, realm and one-use claim in each write. */
function createQuickBooksCredentialUpdateMock(opts?: { persistError?: { message: string } }) {
  let payload: Record<string, unknown> = {};
  let paused = false;
  return {
    rpc: (name: string, args: Record<string, unknown>) => {
      if (name === "checkout_quickbooks_pair") {
        return Promise.resolve({ data: { state: "refresh", refresh: "old-refresh-token", claim: "lease" } });
      }
      if (name === "release_quickbooks_claim") {
        paused = args.p_reconnect === true;
        return Promise.resolve({ error: null });
      }
      assertEquals(name, "save_quickbooks_pair");
      payload = args;
      return Promise.resolve({ data: !opts?.persistError, error: opts?.persistError ?? null });
    },
    get capturedPayload() { return payload; },
    get paused() { return paused; },
  };
}


Deno.test("deriveQuickBooksInvoiceStatus treats void webhook operations as voided", () => {
  assertEquals(
    deriveQuickBooksInvoiceStatus({ Balance: 100, TotalAmt: 100 }, "Void"),
    "voided",
  );
});

Deno.test("deriveQuickBooksInvoiceStatus treats zero balance invoices as paid", () => {
  assertEquals(
    deriveQuickBooksInvoiceStatus({ Balance: 0, TotalAmt: 100, EmailStatus: "EmailSent" }),
    "paid",
  );
});

for (const [label, balance, email, operation, paid, sent] of [
  ["paid", 0, "NotSet", "Update", true, false],
  ["sent", 50, "EmailSent", "Update", false, true],
  ["emailed and paid", 0, "EmailSent", "Update", true, true],
  ["voided", 50, "EmailSent", "Void", false, false],
] as const) {
  Deno.test(`updateMirroredWorkOrders submits one versioned snapshot for ${label}`, async () => {
    const {client,calls} = mirrorClient();
    await updateMirroredWorkOrders(client, {
      organizationId:"org-1", realmId:"realm-1", operation,
      invoice:{Id:"inv-1",SyncToken:"5",Balance:balance,TotalAmt:100,EmailStatus:email} as QuickBooksInvoice,
    });
    assertEquals(calls.length,1);
    assertEquals(calls[0].p_org,"org-1");
    assertEquals(calls[0].p_realm,"realm-1");
    assertEquals(calls[0].p_invoice,"inv-1");
    assertEquals(calls[0].p_order,null);
    assertEquals(calls[0].p_data.revision,"5");
    assertEquals(Boolean(calls[0].p_data.paid),paid);
    assertEquals(Boolean(calls[0].p_data.sent),sent);
  });
}

Deno.test("mirror keeps full QuickBooks amounts separate from the outstanding balance", async () => {
  const { client, calls } = mirrorClient();
  for (const totalTax of [1.20, 0]) {
    await updateMirroredWorkOrders(client, {
      organizationId: "org-1",
      realmId: "realm-1",
      invoice: {
        Id: "inv-1", SyncToken: "7", DocNumber: "EQ-222", Balance: 12.34,
        TotalAmt: 909.58, TxnTaxDetail: { TotalTax: totalTax },
      } as QuickBooksInvoice,
    });
  }
  assertEquals(calls.map(({ p_data: d }) => [d.number, d.totalCents, d.taxCents, d.balance]), [
    ["EQ-222", 90958, 120, 1234],
    ["EQ-222", 90958, 0, 1234],
  ]);
});

Deno.test("mirror never infers tax from a sparse, incomplete or invalid provider response", async () => {
  const { client, calls } = mirrorClient();
  for (const [gross, tax, sparse] of [
    [100, undefined], [undefined, 6], [1, 2], [-1, 0], [2, -1], [99, 0.006],
    [100, Number.NaN], [21_474_836.48, 0], [100, 0, true],
  ] as const) {
    await updateMirroredWorkOrders(client, {
      organizationId: "org-1",
      realmId: "realm-1",
      invoice: {
        Id: "inv-1", SyncToken: "7", Balance: 0, sparse,
        TotalAmt: gross, TxnTaxDetail: { TotalTax: tax },
      } as QuickBooksInvoice,
    });
  }
  for (const { p_data: data } of calls) {
    assertEquals(data.taxCents, undefined);
    assertEquals(data.totalCents, undefined);
    assertEquals(data.balance, 0);
  }
});

Deno.test("fetchPayment returns both payment and intuitTid from response header", async () => {
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = () =>
      Promise.resolve(
        new Response(JSON.stringify({ Payment: { Id: "pay-99", Line: [] } }), {
          status: 200,
          headers: {
            "Content-Type": "application/json",
            intuit_tid: "tid-abc-123",
          },
        }),
      );

    const { payment, intuitTid } = await fetchPayment("token", "realm-1", "pay-99");
    assertEquals(payment.Id, "pay-99");
    assertEquals(intuitTid, "tid-abc-123");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

Deno.test("fetchPayment includes intuit_tid in error message when response is not ok", async () => {
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = () =>
      Promise.resolve(
        new Response("Unauthorized", {
          status: 401,
          headers: { intuit_tid: "tid-err-456" },
        }),
      );

    let thrown = false;
    try {
      await fetchPayment("token", "realm-1", "pay-1");
    } catch (e) {
      thrown = true;
      const msg = e instanceof Error ? e.message : String(e);
      assertEquals(msg.includes("tid-err-456"), true);
    }
    assertEquals(thrown, true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

Deno.test("extractLinkedInvoiceIdsFromPayment collects unique Invoice-linked TxnIds across lines", () => {
  const payment: QuickBooksPayment = {
    Id: "pay-1",
    Line: [
      {
        LinkedTxn: [
          { TxnId: "70", TxnType: "Invoice" },
          { TxnId: "70", TxnType: "Invoice" },
        ],
      },
      {
        LinkedTxn: [
          { TxnId: "71", TxnType: "invoice" },
        ],
      },
    ],
  };
  assertEquals(extractLinkedInvoiceIdsFromPayment(payment), ["70", "71"]);
});

Deno.test("extractLinkedInvoiceIdsFromPayment ignores non-Invoice linked types and blank ids", () => {
  const payment: QuickBooksPayment = {
    Line: [
      {
        LinkedTxn: [
          { TxnId: "80", TxnType: "CreditMemo" },
          { TxnId: "  ", TxnType: "Invoice" },
          { TxnId: "81", TxnType: "Invoice" },
        ],
      },
    ],
  };
  assertEquals(extractLinkedInvoiceIdsFromPayment(payment), ["81"]);
});

Deno.test("extractLinkedInvoiceIdsFromPayment returns empty when no Invoice links", () => {
  assertEquals(extractLinkedInvoiceIdsFromPayment({}), []);
  assertEquals(extractLinkedInvoiceIdsFromPayment({ Line: [] }), []);
  assertEquals(
    extractLinkedInvoiceIdsFromPayment({
      Line: [{ LinkedTxn: [{ TxnId: "1", TxnType: "Check" }] }],
    }),
    [],
  );
});

Deno.test("refreshTokenIfNeeded returns current access_token without refresh when still valid", async () => {
  const futureExpiry = new Date(Date.now() + 30 * 60 * 1000).toISOString();
  const credential = {
    id: "cred-1",
    organization_id: "org-1",
    realm_id: "realm-1",
    access_token: "current-access-token",
    refresh_token: "current-refresh-token",
    access_token_expires_at: futureExpiry,
    refresh_token_expires_at: futureExpiry,
  };
  const fakeClient = { from: () => ({ update: () => ({ eq: () => Promise.resolve({ error: null }) }) }) };

  const result = await refreshTokenIfNeeded(credential, fakeClient as unknown as SupabaseClient, "client-id", "client-secret");
  assertEquals(result.accessToken, "current-access-token");
  assertEquals(result.credential, credential);
});

Deno.test("refreshTokenIfNeeded returns rotated tokens and updated in-memory credential after refresh", async () => {
  const expiredExpiry = new Date(Date.now() - 60 * 1000).toISOString();
  const futureRefresh = new Date(Date.now() + 60 * 24 * 60 * 60 * 1000).toISOString();
  const credential = {
    id: "cred-2",
    organization_id: "org-2",
    realm_id: "realm-2",
    access_token: "old-access-token",
    access_token_expires_at: expiredExpiry,
    refresh_token_expires_at: futureRefresh,
  };

  const mock = createQuickBooksCredentialUpdateMock();

  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = () =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            access_token: "new-access-token",
            refresh_token: "new-refresh-token",
            token_type: "bearer",
            expires_in: 3600,
            x_refresh_token_expires_in: 8726400,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );

    const result = await refreshTokenIfNeeded(credential, mock as unknown as SupabaseClient, "client-id", "client-secret");

    assertEquals(result.accessToken, "new-access-token");
    assertEquals(result.credential.access_token, "new-access-token");
    assertEquals("refresh_token" in result.credential, false);
    assertEquals(result.credential.id, "cred-2");
    assertEquals(mock.capturedPayload.p_access, "new-access-token");
    assertEquals(mock.capturedPayload.p_refresh, "new-refresh-token");
    assertEquals(mock.capturedPayload.p_org, "org-2");
    assertEquals(mock.capturedPayload.p_realm, "realm-2");
    assertEquals(mock.capturedPayload.p_claim, "lease");
    assertEquals(mock.paused, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

Deno.test("refreshTokenIfNeeded throws when QuickBooks token refresh succeeds but credential persistence fails", async () => {
  const expiredExpiry = new Date(Date.now() - 60 * 1000).toISOString();
  const futureRefresh = new Date(Date.now() + 60 * 24 * 60 * 60 * 1000).toISOString();
  const credential = {
    id: "cred-3",
    organization_id: "org-3",
    realm_id: "realm-3",
    access_token: "old-access-token",
    access_token_expires_at: expiredExpiry,
    refresh_token_expires_at: futureRefresh,
  };

  const mock = createQuickBooksCredentialUpdateMock({
    persistError: { message: "simulated quickbooks_credentials update failure" },
  });

  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = () =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            access_token: "new-access-token",
            refresh_token: "new-refresh-token",
            token_type: "bearer",
            expires_in: 3600,
            x_refresh_token_expires_in: 8726400,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );

    await assertRejects(
      async () =>
        await refreshTokenIfNeeded(credential, mock as unknown as SupabaseClient, "client-id", "client-secret"),
      Error,
      "Failed to update QuickBooks credentials after refresh:",
    );
    assertEquals(mock.capturedPayload.p_org, "org-3");
    assertEquals(mock.capturedPayload.p_realm, "realm-3");
    assertEquals(mock.capturedPayload.p_claim, "lease");
    assertEquals(mock.paused, true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

Deno.test("claimInvoiceEvents calls claim RPC with EVENT_BATCH_SIZE and returns rows", async () => {
  let rpcName = "";
  let rpcArgs: Record<string, unknown> = {};
  const fakeClient = {
    rpc: (name: string, args: Record<string, unknown>) => {
      rpcName = name;
      rpcArgs = args;
      return Promise.resolve({
        data: [
          {
            id: "evt-1",
            organization_id: "org-1",
            realm_id: "realm-1",
            entity_name: "Invoice",
            entity_id: "inv-1",
            operation: "Update",
            attempts: 1,
          },
        ],
        error: null,
      });
    },
  };

  const rows = await claimInvoiceEvents(fakeClient as unknown as SupabaseClient);
  assertEquals(rpcName, "claim_quickbooks_invoice_status_events");
  assertEquals(rpcArgs.p_batch_size, EVENT_BATCH_SIZE);
  assertEquals(rows.length, 1);
  assertEquals(rows[0]!.id, "evt-1");
});

Deno.test("claimInvoiceEvents throws when RPC returns an error", async () => {
  const fakeClient = {
    rpc: () =>
      Promise.resolve({
        data: null,
        error: { message: "simulated claim failure" },
      }),
  };

  await assertRejects(
    async () => await claimInvoiceEvents(fakeClient as unknown as SupabaseClient),
    Error,
    "simulated claim failure",
  );
});

function createInvoiceStatusEventMarkMock(opts?: { persistError?: { message: string } }) {
  const eqFilters: Array<[string, unknown]> = [];
  const client = createClient("https://example.supabase.co", "test-anon-key", {
    auth: { persistSession: false },
  });
  Object.defineProperty(client, "from", {
    value: (table: string) => {
      assertEquals(table, "quickbooks_invoice_status_events");
      return {
        update: (_payload: Record<string, unknown>) => ({
          eq(col: string, val: unknown) {
            eqFilters.push([col, val]);
            return this;
          },
          count: 1,
          error: opts?.persistError ?? null,
        }),
      };
    },
  });
  return { client, eqFilters };
}

Deno.test("markEvent scopes update by id and organization_id", async () => {
  const mock = createInvoiceStatusEventMarkMock();

  await markEvent(mock.client, {id:"evt-mark-1", organization_id:"org-mark-1",attempts:2},"processed");

  assertEquals(mock.eqFilters,[["id","evt-mark-1"],["organization_id","org-mark-1"],["status","processing"],["attempts",2]]);
});

Deno.test("markEvent throws when quickbooks_invoice_status_events update fails", async () => {
  const mock = createInvoiceStatusEventMarkMock({
    persistError: { message: "simulated mark failure" },
  });

  await assertRejects(
    async () =>
      await markEvent(mock.client,{id:"evt-mark-1", organization_id:"org-1",attempts:1},"processed"),
    Error,
    "Failed to mark invoice status event evt-mark-1:",
  );
  assertEquals(mock.eqFilters, [["id", "evt-mark-1"], ["organization_id", "org-1"], ["status","processing"], ["attempts",1]]);
});

// ---------------------------------------------------------------------------
// processInvoiceEvents: bookkeeping isolation tests
// ---------------------------------------------------------------------------

/** Build a fake SupabaseClient sufficient to exercise processInvoiceEvents.
 * The single event is an Invoice. Business logic succeeds when opts.businessFail
 * is false (default); a valid QBO Invoice response must be set via globalThis.fetch.
 */
function createProcessEventsClient(opts: {
  markProcessedError?: string;
  markErrorError?: string;
  businessFail?: boolean;
}): { client: SupabaseClient; statusUpdates: string[] } {
  const statusUpdates: string[] = [];

  const workOrderBuilder: Record<string, unknown> = {};
  const noopFn = () => workOrderBuilder;
  workOrderBuilder["update"] = noopFn;
  workOrderBuilder["eq"] = noopFn;
  workOrderBuilder["is"] = noopFn;
  workOrderBuilder["select"] = () => Promise.resolve({ data: [{ id: "wo-1" }], error: null });
  (workOrderBuilder as Record<string, unknown>)["then"] = (fn: (v: unknown) => unknown) =>
    Promise.resolve({ error: null }).then(fn);

  const credentialsData = opts.businessFail
    ? []
    : [
        {
          id: "cred-1",
          organization_id: "org-1",
          realm_id: "realm-1",
          access_token: "valid-token",
          refresh_token: "rt",
          access_token_expires_at: new Date(Date.now() + 3_600_000).toISOString(),
          refresh_token_expires_at: new Date(Date.now() + 3_600_000).toISOString(),
        },
      ];

  const client = {
    rpc: (name: string) => name==="reflect_invoice" ? Promise.resolve({data:1,error:null}) :
      Promise.resolve({
        data: [
          {
            id: "evt-pi-test",
            organization_id: "org-1",
            realm_id: "realm-1",
            entity_name: "Invoice",
            entity_id: "inv-pi-test",
            operation: "Update",
            attempts: 1,
          },
        ],
        error: null,
      }),
    from: (table: string) => {
      if (table === "work_orders") return workOrderBuilder;
      if (table === "quickbooks_credentials") {
        return {
          select: () => ({
            in: () => ({
              in: () => Promise.resolve({ data: credentialsData, error: null }),
            }),
          }),
        };
      }
      if (table === "quickbooks_invoice_status_events") {
        return {
          update: (payload: { status: string }) => {
            statusUpdates.push(payload.status);
            const shouldFail =
              (payload.status === "processed" && opts.markProcessedError) ||
              (payload.status === "error" && opts.markErrorError);
            return { eq() { return this; }, count: 1, error: shouldFail ? { message: shouldFail } : null };
          },
        };
      }
      return {};
    },
  };

  return { client: client as unknown as SupabaseClient, statusUpdates };
}

Deno.test("processInvoiceEvents: processed-mark failure does not re-mark event as error", async () => {
  const { client, statusUpdates } = createProcessEventsClient({
    markProcessedError: "simulated DB error on processed update",
  });

  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = () =>
      Promise.resolve(
        new Response(
          JSON.stringify({ Invoice: { Id: "inv-pi-test", Balance: 50, TotalAmt: 100 } }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );

    const result = await processInvoiceEvents(client, "cid", "csecret");

    assertEquals(result.processed, 0, "no events should count as processed");
    assertEquals(result.failed, 1, "failed count should reflect the bookkeeping failure");
    assertEquals(
      statusUpdates.includes("error"),
      false,
      "should NOT write error status after successful side effects",
    );
    assertEquals(
      statusUpdates.includes("processed"),
      true,
      "should have attempted to write processed status",
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

Deno.test("processInvoiceEvents: error-mark persistence failure is swallowed and does not propagate", async () => {
  // businessFail=true → credentials return empty → business logic throws
  const { client, statusUpdates } = createProcessEventsClient({
    businessFail: true,
    markErrorError: "simulated DB error on error update",
  });

  const result = await processInvoiceEvents(client, "cid", "csecret");

  assertEquals(result.processed, 0);
  assertEquals(result.failed, 1, "business failure still increments failed count");
  assertEquals(
    statusUpdates.includes("error"),
    true,
    "should have attempted to write error status",
  );
  // The function must return normally; the mark-error DB failure must be swallowed.
});

Deno.test("fetchInvoice returns null when invoice is deleted or not found (404 or Fault 610)", async () => {
  const originalFetch = globalThis.fetch;
  try {
    // 404
    globalThis.fetch = () => Promise.resolve(new Response(null, { status: 404 }));
    const res404 = await fetchInvoice("tok", "realm", "inv-404");
    assertEquals(res404.invoice, null);

    // 400 with 610 Fault
    globalThis.fetch = () =>
      Promise.resolve(
        new Response(
          JSON.stringify({ Fault: { Error: [{ code: "610", Message: "Object Not Found" }] } }),
          { status: 400, headers: { "Content-Type": "application/json" } },
        ),
      );
    const res610 = await fetchInvoice("tok", "realm", "inv-610");
    assertEquals(res610.invoice, null);

    // 200 with status: "Deleted"
    globalThis.fetch = () =>
      Promise.resolve(
        new Response(
          JSON.stringify({ Invoice: { Id: "inv-del", status: "Deleted" } }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );
    const resDel = await fetchInvoice("tok", "realm", "inv-del");
    assertEquals(resDel.invoice, null);

    globalThis.fetch = () => Promise.resolve(Response.json({ Invoice: { Id: "inv-other" } }));
    await assertRejects(() => fetchInvoice("tok", "realm", "inv-expected"), Error, "different invoice");

    // 200 with missing Invoice.Id throws
    globalThis.fetch = () =>
      Promise.resolve(
        new Response(
          JSON.stringify({ Invoice: {} }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );
    await assertRejects(
      () => fetchInvoice("tok", "realm", "inv-malformed"),
      Error,
      "no Invoice.Id",
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

Deno.test("handleDeletedQuickBooksInvoice commits log and mirror removal in one RPC", async () => {
  const {client,calls} = mirrorClient();
  await handleDeletedQuickBooksInvoice(client, {
    organizationId:"org-1", realmId:"realm-1", invoiceId:"inv-1", workOrderId:"wo-1",
  });
  assertEquals(calls,[{p_org:"org-1",p_realm:"realm-1",p_invoice:"inv-1",p_order:"wo-1",p_data:{deleted:true}}]);
});

Deno.test("handleDeletedQuickBooksInvoice propagates transactional failures", async () => {
  const {client,calls} = mirrorClient(true);
  await assertRejects(()=>handleDeletedQuickBooksInvoice(client, {
    organizationId:"org-1",realmId:"realm-1",invoiceId:"inv-1",workOrderId:"wo-1",
  }),Error,"db write error");
  assertEquals(calls.length,1);
});

Deno.test("processInvoiceEvents: handles not-found payment-linked invoices by calling handleDeletedQuickBooksInvoice", async () => {
  const deletions: Array<Record<string, unknown>> = [];
  const statusUpdates: string[] = [];

  const credentialsData = [
    {
      organization_id: "org-1",
      realm_id: "realm-1",
      access_token: "tok",
      refresh_token: "ref",
      access_token_expires_at: new Date(Date.now() + 3600000).toISOString(),
      refresh_token_expires_at: new Date(Date.now() + 86400000).toISOString(),
    },
  ];

  const client: any = {
    rpc: (name: string, args: Record<string,unknown>) =>
      name==="reflect_invoice" ? Promise.resolve({data:deletions.push(args),error:null}) :
      Promise.resolve({
        data: [
          {
            id: "evt-payment-1",
            organization_id: "org-1",
            realm_id: "realm-1",
            entity_name: "Payment",
            entity_id: "pay-1",
            operation: "Create",
            attempts: 1,
          },
        ],
        error: null,
      }),
    from: (table: string) => {
      if (table === "quickbooks_credentials") {
        return {
          select: () => ({
            in: () => ({
              in: () => Promise.resolve({ data: credentialsData, error: null }),
            }),
          }),
        };
      }
      if (table === "quickbooks_invoice_status_events") {
        return {
          update: (payload: { status: string }) => {
            statusUpdates.push(payload.status);
            return { eq() { return this; }, count: 1, error: null };
          },
        };
      }
      return {};
    },
  };

  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/payment/")) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              Payment: {
                Id: "pay-1",
                Line: [
                  {
                    LinkedTxn: [{ TxnId: "inv-deleted", TxnType: "Invoice" }],
                  },
                ],
              },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          ),
        );
      }
      if (url.includes("/invoice/inv-deleted")) {
        return Promise.resolve(new Response(null, { status: 404 }));
      }
      return Promise.resolve(new Response(null, { status: 404 }));
    };

    const result = await processInvoiceEvents(client, "cid", "csecret");
    assertEquals(result.processed, 1);
    assertEquals(result.failed, 0);

    assertEquals(deletions,[{p_org:"org-1",p_realm:"realm-1",p_order:null,p_invoice:"inv-deleted",p_data:{deleted:true,event:undefined}}]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

Deno.test("processInvoiceEvents: processes Invoice delete events without QuickBooks credentials", async () => {
  const deletions: Array<Record<string, unknown>> = [];
  const statusUpdates: string[] = [];

  const client: any = {
    rpc: (name: string, args: Record<string,unknown>) =>
      name==="reflect_invoice" ? Promise.resolve({data:deletions.push(args),error:null}) :
      Promise.resolve({
        data: [
          {
            id: "evt-del-1",
            organization_id: "org-1",
            realm_id: "realm-1",
            entity_name: "Invoice",
            entity_id: "inv-del-1",
            operation: "Delete",
            attempts: 1,
          },
        ],
        error: null,
      }),
    from: (table: string) => {
      if (table === "quickbooks_credentials") {
        return {
          select: () => ({
            in: () => ({
              in: () => Promise.resolve({ data: [], error: null }),
            }),
          }),
        };
      }
      if (table === "quickbooks_invoice_status_events") {
        return {
          update: (payload: { status: string }) => {
            statusUpdates.push(payload.status);
            return { eq() { return this; }, count: 1, error: null };
          },
        };
      }
      return {};
    },
  };

  const result = await processInvoiceEvents(client, "cid", "csecret");
  assertEquals(result.processed, 1);
  assertEquals(result.failed, 0);
  assertEquals(statusUpdates, ["processed"]);

  assertEquals(deletions,[{p_org:"org-1",p_realm:"realm-1",p_order:null,p_invoice:"inv-del-1",p_data:{deleted:true,event:"evt-del-1"}}]);
});

Deno.test("failed reconciliation records an attempt without advancing the last successful check", async () => {
  let patch: Record<string, unknown> = {};
  let order = "";
  let scope = "";
  const client = createClient("http://127.0.0.1:51433", "fixture", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: async (input, init) => {
        const req = new Request(input, init);
        const url = new URL(req.url);
        if (url.pathname.endsWith("/quickbooks_credentials")) return Response.json([]);
        if (req.method === "PATCH") {
          patch = await req.json();
          scope = url.searchParams.get("organization_id") ?? "";
          return new Response(null, { status: 204 });
        }
        order = url.searchParams.get("order") ?? "";
        return Response.json([{
          id: "job-1", organization_id: "org-1", quickbooks_invoice_id: "101",
          quickbooks_realm_id: "991", invoice_last_attempt_at: null,
        }]);
      },
    },
  });
  const failures: string[] = [];
  const result = await __syncTestables.reconcileOpenInvoices(client, "id", "secret", {
    read: () => { throw new Error("Unexpected successful provider read"); },
    failed: (org) => failures.push(org),
  });
  assertEquals(result, { reconciled: 0, failed: 1 });
  assertEquals(failures, ["org-1"]);
  assertEquals(order, "invoice_last_attempt_at.asc.nullsfirst,id.asc");
  assertEquals(scope, "eq.org-1");
  assertEquals(Object.keys(patch).sort(), ["invoice_last_attempt_at", "invoice_sync_error"]);
});
