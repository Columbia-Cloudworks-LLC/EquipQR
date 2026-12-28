import { assertEquals, assertThrows } from "jsr:@std/assert@1";
import {
  type InvoiceConfirmation,
  type InvoiceDetails,
  InvoiceReviewError,
  isCalendarDate,
  mergeInvoiceLines,
  updateBlockingReason,
  validateConfirmation,
} from "./qbo-invoice-review.ts";
import type { QuickBooksInvoice } from "./qbo-invoice-payload.ts";
import {
  createQuickBooksInvoice,
  updateQuickBooksInvoice,
} from "./qbo-invoice-api.ts";
import type { PreparedInvoiceArtifacts } from "./qbo-export-context.ts";

const services = [{ key: "pm:123", description: "PM — Monthly", amount: 600 }];
const confirmation: InvoiceConfirmation = {
  source_fingerprint: "fixture",
  invoice_date: "2026-09-21",
  due_date: "2026-10-21",
  payment_term_id: null,
  service_dates: { "pm:123": "2026-08-05" },
  existing_invoice_id: null,
  existing_sync_token: null,
};
const saved: InvoiceDetails = {
  invoice_date: null,
  due_date: null,
  payment_term_id: null,
  service_dates: {},
  qb_line_ids: { "pm:123": "1", __realm_id: "realm", __invoice_id: "90" },
};
const line = {
  Id: "1",
  Amount: 600,
  DetailType: "SalesItemLineDetail" as const,
  Description: "old narrative",
  SalesItemLineDetail: {
    ItemRef: { value: "5" },
    Qty: 2,
    UnitPrice: 300,
    ServiceDate: "2026-08-05",
  },
};
const existing: QuickBooksInvoice = {
  Id: "90",
  SyncToken: "3",
  CustomerRef: { value: "32" },
  Line: [line],
  TxnDate: "2026-09-21",
  DueDate: "2026-10-21",
};
const generated = [{
  ...line,
  Id: undefined,
  Amount: 0,
  Description: "PM — Monthly",
  SalesItemLineDetail: { ...line.SalesItemLineDetail, Qty: 1, UnitPrice: 0 },
}];
Deno.test("reconciled tickets cannot gain a charge at confirmation or preserve unrelated provider charges", () => {
  assertThrows(
    () => validateConfirmation({
      ...confirmation, zero_price_overrides_cents: { "pm:123": 500 },
    }, null, services, [], true),
    InvoiceReviewError, "check repair approval",
  );
  const approved = [{ key: "pm:123", description: "Service", quantity: 2, amount: 600 }];
  assertEquals(updateBlockingReason(existing, saved, approved, "realm", true), null);
  assertEquals(!!updateBlockingReason(existing, saved, [{ ...approved[0], quantity: 3 }], "realm", true), true);
  assertEquals(!!updateBlockingReason(existing, saved, [{ ...approved[0], amount: 650 }], "realm", true), true);
  assertEquals(!!updateBlockingReason({
    ...existing, Line: [line, { ...line, Id: "2" }],
  }, saved, approved, "realm", true), true);
});

Deno.test("dates reject impossible dates and preserve historical calendar dates", () => {
  assertEquals(isCalendarDate("2026-02-29"), false);
  assertEquals(isCalendarDate("2024-02-29"), true);
  assertEquals(isCalendarDate("2026-08-05T00:00:00Z"), false);
  assertEquals(
    validateConfirmation(confirmation, null, services, []).invoice_date,
    "2026-09-21",
  );
  assertThrows(
    () =>
      validateConfirmation(
        { ...confirmation, invoice_date: "" },
        null,
        services,
        [],
      ),
    InvoiceReviewError,
  );
  assertThrows(
    () =>
      validateConfirmation(
        { ...confirmation, service_dates: {} },
        null,
        services,
        [],
      ),
    InvoiceReviewError,
  );
});
Deno.test("re-export preserves manually priced lines and unrelated manual lines", () => {
  const manual = { ...line, Id: "2", Description: "Manual extra" };
  const merged = mergeInvoiceLines(
    generated,
    services,
    { ...existing, Line: [line, manual] },
    saved,
    { ...confirmation, existing_invoice_id: "90", existing_sync_token: "3" },
    "realm",
  );
  assertEquals(merged[0].Amount, 600);
  assertEquals(merged[0].SalesItemLineDetail.Qty, 2);
  assertEquals(merged[0].SalesItemLineDetail.UnitPrice, 300);
  assertEquals(merged[0].Description, "PM — Monthly");
  assertEquals(merged[1], manual);
  assertEquals(merged.length, 2);
});
Deno.test("legacy mappings, online payment delivery and stale reviews block safe update", () => {
  assertEquals(
    updateBlockingReason(
      existing,
      { ...saved, qb_line_ids: {} },
      services,
      "realm",
    )
      ?.includes("association"),
    true,
  );
  assertEquals(
    updateBlockingReason(
      { ...existing, AllowOnlineACHPayment: true },
      saved,
      services,
      "realm",
    )?.includes("delivery"),
    true,
  );
  assertThrows(
    () =>
      validateConfirmation(
        {
          ...confirmation,
          existing_invoice_id: "90",
          existing_sync_token: "2",
        },
        existing,
        services,
        [],
      ),
    InvoiceReviewError,
  );
  assertThrows(
    () =>
      validateConfirmation(
        {
          ...confirmation,
          existing_invoice_id: "90",
          existing_sync_token: "3",
          invoice_date: "2026-09-20",
        },
        existing,
        services,
        [],
      ),
    InvoiceReviewError,
  );
});
Deno.test("create sends selected dates and disables imported invoice automatic payment delivery; update is sparse", async () => {
  const originalFetch = globalThis.fetch;
  const urls: string[] = [];
  const bodies: QuickBooksInvoice[] = [];
  globalThis.fetch = (input, init) => {
    urls.push(String(input));
    const body = JSON.parse(String(init?.body));
    bodies.push(body);
    return Promise.resolve(
      Response.json({ Invoice: { ...body, Id: "90", SyncToken: "4" } }),
    );
  };
  try {
    const artifacts: PreparedInvoiceArtifacts = {
      invoiceLines: generated,
      privateNote: "",
      customerMemo: "",
      customFields: [],
    };
    const mapping = {
      quickbooks_customer_id: "32",
      display_name: "Customer",
      customer_account_id: null,
      cached_is_tax_exempt: null,
      tax_status_synced_at: null,
    };
    const tax = {
      verified: true,
      source: "quickbooks" as const,
      isTaxExempt: true,
    };
    await createQuickBooksInvoice(
      "token",
      "realm",
      "work-order",
      mapping,
      artifacts,
      tax,
      confirmation,
      () => {},
    );
    assertEquals(urls[0].includes("requestid=equipqr-work-order"), true);
    assertEquals(bodies[0].TxnDate, "2026-09-21");
    assertEquals(bodies[0].DueDate, "2026-10-21");
    assertEquals(bodies[0].AllowOnlineACHPayment, false);
    assertEquals(bodies[0].AllowOnlineCreditCardPayment, false);
    assertEquals(bodies[0].EmailStatus, "NotSet");

    await createQuickBooksInvoice(
      "token",
      "realm",
      "work-order",
      mapping,
      artifacts,
      tax,
      confirmation,
      () => {},
      "attempt-123",
    );
    assertEquals(urls[1].includes("requestid=equipqr-work-order-attempt-123"), true);

    await createQuickBooksInvoice(
      "token",
      "realm",
      "12345678-1234-1234-1234-123456789012",
      mapping,
      artifacts,
      tax,
      confirmation,
      () => {},
      "87654321-4321-4321-4321-210987654321",
    );
    const uuidUrl = new URL(urls[2]);
    const reqId = uuidUrl.searchParams.get("requestid") ?? "";
    assertEquals(reqId.startsWith("eq-"), true);
    assertEquals(reqId.length <= 50, true);

    await updateQuickBooksInvoice(
      "token",
      "realm",
      existing,
      mapping,
      artifacts,
      tax,
      confirmation,
      () => {},
    );
    assertEquals(bodies[3].sparse, true);
    assertEquals(bodies[3].TxnDate, undefined);
    assertEquals(bodies[3].DueDate, undefined);
    assertEquals(bodies[3].AllowOnlineACHPayment, undefined);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

Deno.test("line provenance rejects another company or invoice and preserves non-sales lines", () => {
  assertEquals(
    updateBlockingReason(existing, saved, services, "other-realm")?.includes(
      "association",
    ),
    true,
  );
  assertEquals(
    updateBlockingReason(
      { ...existing, Id: "other-invoice" },
      saved,
      services,
      "realm",
    )?.includes("association"),
    true,
  );
  const actualApiInvoice: QuickBooksInvoice = JSON.parse(JSON.stringify({
    ...existing,
    Line: [line, {
      Id: "2",
      DetailType: "SubTotalLineDetail",
      Amount: 600,
      SubTotalLineDetail: {},
    }, {
      Id: "3",
      DetailType: "DiscountLineDetail",
      Amount: 60,
      DiscountLineDetail: { PercentBased: true, DiscountPercent: 10 },
    }],
  }));
  const merged = mergeInvoiceLines(
    [{
      ...generated[0],
      SalesItemLineDetail: {
        ...generated[0].SalesItemLineDetail,
        TaxCodeRef: { value: "NON" },
      },
    }],
    services,
    actualApiInvoice,
    saved,
    {
      ...confirmation,
      overwrite_existing_dates: true,
      service_dates: { "pm:123": "2026-09-01" },
    },
    "realm",
  );
  assertEquals(merged[0].SalesItemLineDetail.ServiceDate, "2026-08-05");
  assertEquals(merged[0].SalesItemLineDetail.TaxCodeRef, { value: "NON" });
  assertEquals(merged.slice(1), actualApiInvoice.Line.slice(1));
});
Deno.test("source fingerprints are stable across key order and detect changed costs", async () => {
  const { invoiceSourceFingerprint } = await import("./qbo-invoice-review.ts");
  assertEquals(
    await invoiceSourceFingerprint({ cost: 100, note: "work" }),
    await invoiceSourceFingerprint({ note: "work", cost: 100 }),
  );
  assertEquals(
    await invoiceSourceFingerprint({ cost: 100 }) ===
      await invoiceSourceFingerprint({ cost: 500 }),
    false,
  );
});
Deno.test("review validation messages remain useful without reflecting arbitrary error text", async () => {
  const { createErrorResponse } = await import(
    "../_shared/supabase-clients.ts"
  );
  const message =
    "Work order billing details changed since review. Reload and review the invoice again.";
  assertEquals((await createErrorResponse(message, 409).json()).error, message);
  const zeroCharge = "Add a charge before exporting. QuickBooks cannot collect payment on a $0 invoice.";
  assertEquals((await createErrorResponse(zeroCharge, 409).json()).error, zeroCharge);
  const invalidCharge = "Enter a valid price for each unpriced invoice line.";
  assertEquals((await createErrorResponse(invalidCharge, 409).json()).error, invalidCharge);
  assertEquals(
    (await createErrorResponse(message + " secret", 409).json()).error ===
      message + " secret",
    false,
  );
});

Deno.test("isQuickBooksNotFoundError detects 404 and 400 Fault Object Not Found / 610", async () => {
  const { isQuickBooksNotFoundError } = await import("./qbo-invoice-api.ts");
  assertEquals(isQuickBooksNotFoundError(404, null), true);
  assertEquals(
    isQuickBooksNotFoundError(400, {
      Error: [{ code: "610", Message: "Object Not Found" }],
    }),
    true,
  );
  assertEquals(
    isQuickBooksNotFoundError(400, {
      Error: [{ Message: "Object Not Found" }],
    }),
    true,
  );
  assertEquals(
    isQuickBooksNotFoundError(400, {
      Error: [{ Detail: "Object Not Found : No entity found with Id: 123" }],
    }),
    true,
  );
  assertEquals(
    isQuickBooksNotFoundError(400, {
      Error: [{ code: "2030", Message: "Invalid date format" }],
    }),
    false,
  );
  assertEquals(isQuickBooksNotFoundError(500, null), false);
});

Deno.test("fetchExistingInvoiceForUpdate returns null when invoice is deleted or not found", async () => {
  const { fetchExistingInvoiceForUpdate } = await import("./qbo-invoice-api.ts");
  const originalFetch = globalThis.fetch;

  // 1. 404 Not Found
  globalThis.fetch = () => Promise.resolve(new Response(null, { status: 404 }));
  try {
    const res = await fetchExistingInvoiceForUpdate("token", "realm", "inv-404", () => {});
    assertEquals(res, null);
  } finally {
    globalThis.fetch = originalFetch;
  }

  // 2. 400 with Fault code 610 Object Not Found
  globalThis.fetch = () =>
    Promise.resolve(
      new Response(
        JSON.stringify({
          Fault: { Error: [{ code: "610", Message: "Object Not Found" }] },
        }),
        { status: 400, headers: { "Content-Type": "application/json" } },
      ),
    );
  try {
    const res = await fetchExistingInvoiceForUpdate("token", "realm", "inv-610", () => {});
    assertEquals(res, null);
  } finally {
    globalThis.fetch = originalFetch;
  }

  // 3. 200 with status: "Deleted"
  globalThis.fetch = () =>
    Promise.resolve(
      new Response(
        JSON.stringify({
          Invoice: { Id: "inv-del", status: "Deleted" },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
  try {
    const res = await fetchExistingInvoiceForUpdate("token", "realm", "inv-del", () => {});
    assertEquals(res, null);
  } finally {
    globalThis.fetch = originalFetch;
  }

  // 4. 200 active invoice
  globalThis.fetch = () =>
    Promise.resolve(
      new Response(
        JSON.stringify({
          Invoice: { Id: "inv-live", SyncToken: "1" },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
  try {
    const res = await fetchExistingInvoiceForUpdate("token", "realm", "inv-live", () => {});
    assertEquals(res?.Id, "inv-live");
  } finally {
    globalThis.fetch = originalFetch;
  }

  // 5. 200 with missing Invoice or missing Invoice.Id throws instead of returning null
  globalThis.fetch = () =>
    Promise.resolve(
      new Response(
        JSON.stringify({ Invoice: {} }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
  try {
    let threw = false;
    try {
      await fetchExistingInvoiceForUpdate("token", "realm", "inv-malformed", () => {});
    } catch {
      threw = true;
    }
    assertEquals(threw, true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

Deno.test("loadInvoiceReviewContext cleans up deleted invoices and marks wasDeleted", async () => {
  const { loadInvoiceReviewContext } = await import("./qbo-invoice-review.ts");
  const originalFetch = globalThis.fetch;

  const updates: Array<{ table: string; payload: Record<string, unknown> }> = [];

  const deletions: Array<Record<string, unknown>> = [];
  const mockSupabase: any = {
    rpc: (name: string, args: Record<string,unknown>) => {
      assertEquals(name, "reflect_invoice");
      deletions.push(args);
      assertEquals(args.p_invoice, "old-inv");
      return Promise.resolve({data:1,error:null});
    },
    from: (table: string) => {
      const builder: any = {
        select: () => builder,
        eq: () => builder,
        order: () => builder,
        limit: () => builder,
        maybeSingle: () => {
          if (table === "work_order_invoice_details") {
            return Promise.resolve({
              data: {
                invoice_date: null,
                due_date: null,
                payment_term_id: null,
                service_dates: {},
                qb_line_ids: { "pm:123": "1", __invoice_id: "old-inv", __realm_id: "realm-1" },
              },
              error: null,
            });
          }
          if (table === "quickbooks_export_logs") {
            return Promise.resolve({
              data: { id: "log-1", quickbooks_invoice_id: "old-inv" },
              error: null,
            });
          }
          return Promise.resolve({ data: null, error: null });
        },
        update: (payload: Record<string, unknown>) => {
          const entry = { table, payload, filters: {} as Record<string, unknown> };
          updates.push(entry);
          builder.eq = (col: string, val: unknown) => {
            entry.filters[col] = val;
            return builder;
          };
          builder.contains = (col: string, val: unknown) => {
            entry.filters[`${col}_contains`] = val;
            return builder;
          };
          return builder;
        },
      };
      return builder;
    },
  };

  globalThis.fetch = (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes("/customer/")) {
      return Promise.resolve(new Response(JSON.stringify({ Customer: {} }), { status: 200 }));
    }
    if (url.includes("Term")) {
      return Promise.resolve(new Response(JSON.stringify({ QueryResponse: { Term: [] } }), { status: 200 }));
    }
    if (url.includes("/invoice/old-inv")) {
      return Promise.resolve(new Response(JSON.stringify({ Fault: { Error: [{ code: "610", Message: "Object Not Found" }] } }), { status: 400 }));
    }
    return Promise.resolve(new Response(null, { status: 404 }));
  };

  try {
    const context = await loadInvoiceReviewContext(
      mockSupabase,
      "token",
      "realm-1",
      "wo-123",
      "org-1",
      "cust-1",
      () => {},
    );

    assertEquals(context.wasDeleted, true);
    assertEquals(context.existing, null);
    assertEquals(context.saved.qb_line_ids, {});

    assertEquals(deletions,[{p_org:"org-1",p_realm:"realm-1",p_order:"wo-123",p_invoice:"old-inv",p_data:{deleted:true}}]);

    const detailsUpdate = updates.find((u) => u.table === "work_order_invoice_details") as any;
    assertEquals(detailsUpdate?.payload.qb_line_ids, {});
    assertEquals(detailsUpdate?.filters.work_order_id, "wo-123");
    assertEquals(detailsUpdate?.filters.organization_id, "org-1");
    assertEquals(detailsUpdate?.filters.qb_line_ids_contains, {
      __invoice_id: "old-inv",
      __realm_id: "realm-1",
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

Deno.test("loadInvoiceReviewContext does not clear qb_line_ids if they belong to a concurrent replacement invoice", async () => {
  const { loadInvoiceReviewContext } = await import("./qbo-invoice-review.ts");
  const originalFetch = globalThis.fetch;
  const updates: Array<{ table: string; payload: Record<string, unknown>; filters: Record<string, unknown> }> = [];

  const mockSupabase: any = {
    rpc: (name: string, args: Record<string,unknown>) => {
      assertEquals(name, "reflect_invoice");
      assertEquals(args.p_invoice, "old-inv");
      return Promise.resolve({data:1,error:null});
    },
    from: (table: string) => {
      const builder: any = {
        select: () => builder,
        eq: () => builder,
        order: () => builder,
        limit: () => builder,
        maybeSingle: () => {
          if (table === "work_order_invoice_details") {
            return Promise.resolve({
              data: {
                invoice_date: null,
                due_date: null,
                payment_term_id: null,
                service_dates: {},
                qb_line_ids: { "pm:123": "2", __invoice_id: "replacement-inv", __realm_id: "realm-1" },
              },
              error: null,
            });
          }
          if (table === "quickbooks_export_logs") {
            return Promise.resolve({
              data: { id: "log-1", quickbooks_invoice_id: "old-inv" },
              error: null,
            });
          }
          return Promise.resolve({ data: null, error: null });
        },
        update: (payload: Record<string, unknown>) => {
          const entry = { table, payload, filters: {} as Record<string, unknown> };
          updates.push(entry);
          builder.eq = (col: string, val: unknown) => {
            entry.filters[col] = val;
            return builder;
          };
          builder.contains = (col: string, val: unknown) => {
            entry.filters[`${col}_contains`] = val;
            return builder;
          };
          return builder;
        },
      };
      return builder;
    },
  };

  globalThis.fetch = (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes("/customer/")) {
      return Promise.resolve(new Response(JSON.stringify({ Customer: {} }), { status: 200 }));
    }
    if (url.includes("Term")) {
      return Promise.resolve(new Response(JSON.stringify({ QueryResponse: { Term: [] } }), { status: 200 }));
    }
    if (url.includes("/invoice/old-inv")) {
      return Promise.resolve(new Response(JSON.stringify({ Fault: { Error: [{ code: "610", Message: "Object Not Found" }] } }), { status: 400 }));
    }
    return Promise.resolve(new Response(null, { status: 404 }));
  };

  try {
    const context = await loadInvoiceReviewContext(
      mockSupabase,
      "token",
      "realm-1",
      "wo-123",
      "org-1",
      "cust-1",
      () => {},
    );

    assertEquals(context.wasDeleted, true);
    assertEquals(context.saved.qb_line_ids.__invoice_id, "replacement-inv");
    const detailsUpdate = updates.find((u) => u.table === "work_order_invoice_details");
    assertEquals(detailsUpdate, undefined);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

Deno.test("loadInvoiceReviewContext retains wasDeleted on subsequent reviews after deletion was already marked", async () => {
  const { loadInvoiceReviewContext } = await import("./qbo-invoice-review.ts");
  const originalFetch = globalThis.fetch;

  const mockSupabase: any = {
    rpc: (name: string, args: Record<string,unknown>) => {
      assertEquals(name, "reflect_invoice");
      assertEquals(args.p_invoice, "old-inv");
      return Promise.resolve({data:1,error:null});
    },
    from: (table: string) => {
      const builder: any = {
        select: () => builder,
        eq: (_col: string, val: unknown) => {
          if (val === "success" || val === "error") {
            builder._status = val;
          }
          return builder;
        },
        order: () => builder,
        limit: () => builder,
        contains: () => builder,
        maybeSingle: () => {
          if (table === "work_order_invoice_details") {
            return Promise.resolve({
              data: {
                invoice_date: null,
                due_date: null,
                payment_term_id: null,
                service_dates: {},
                qb_line_ids: {},
              },
              error: null,
            });
          }
          if (table === "quickbooks_export_logs") {
            if (builder._status === "success") {
              return Promise.resolve({ data: null, error: null });
            }
            return Promise.resolve({
              data: {
                id: "log-del",
                quickbooks_invoice_id: "old-inv",
                created_at: "2026-10-02T12:00:00Z",
              },
              error: null,
            });
          }
          return Promise.resolve({ data: null, error: null });
        },
        update: () => builder,
      };
      return builder;
    },
  };

  globalThis.fetch = (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes("/customer/")) {
      return Promise.resolve(new Response(JSON.stringify({ Customer: {} }), { status: 200 }));
    }
    if (url.includes("Term")) {
      return Promise.resolve(new Response(JSON.stringify({ QueryResponse: { Term: [] } }), { status: 200 }));
    }
    return Promise.resolve(new Response(null, { status: 404 }));
  };

  try {
    const context = await loadInvoiceReviewContext(
      mockSupabase,
      "token",
      "realm-1",
      "wo-123",
      "org-1",
      "cust-1",
      () => {},
    );

    assertEquals(context.wasDeleted, true);
    assertEquals(context.existing, null);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

Deno.test("new invoice rejects a zero-dollar total before calling QuickBooks", () => {
  assertThrows(
    () => validateConfirmation(
      confirmation,
      null,
      [{ key: "pm:123", description: "PM — Monthly", amount: 0 }],
      [],
    ),
    InvoiceReviewError,
    "Add a charge",
  );
});

Deno.test("confirmed PM charge becomes a real QuickBooks invoice line", () => {
  const zeroServices = [{ key: "pm:123", description: "PM — Monthly", amount: 0 }];
  const priced = validateConfirmation(
    { ...confirmation, zero_price_overrides_cents: { "pm:123": 12500 } },
    null,
    zeroServices,
    [],
  );
  const merged = mergeInvoiceLines(generated, zeroServices, null, saved, priced, "realm");
  assertEquals(merged[0].Amount, 125);
  assertEquals(merged[0].SalesItemLineDetail.Qty, 1);
  assertEquals(merged[0].SalesItemLineDetail.UnitPrice, 125);
});

Deno.test("unpriced line overrides reject unknown and malformed amounts", () => {
  const zeroServices = [{ key: "pm:123", description: "PM — Monthly", amount: 0 }];
  const invalidOverrides: Record<string, number>[] = [
    { "other": 100 },
    { "pm:123": -100 },
    { "pm:123": 1.5 },
  ];
  for (const overrides of invalidOverrides) {
    assertThrows(
      () => validateConfirmation(
        { ...confirmation, zero_price_overrides_cents: overrides },
        null,
        zeroServices,
        [],
      ),
      InvoiceReviewError,
      "Enter a valid price",
    );
  }
});

Deno.test("a confirmed charge cannot overwrite prices on an existing invoice", () => {
  assertThrows(
    () => validateConfirmation(
      {
        ...confirmation,
        existing_invoice_id: "90",
        existing_sync_token: "3",
        zero_price_overrides_cents: { "pm:123": 12500 },
      },
      existing,
      [{ key: "pm:123", description: "PM — Monthly", amount: 0 }],
      [],
    ),
    InvoiceReviewError,
    "Edit prices on an existing invoice",
  );
});
