// Local audit harness. Import the actual handler and use local Auth, Vault,
// PostgREST and transactions. No external sockets are granted to this process.
import type { invoicePayload } from "../../supabase/functions/quickbooks-export-invoice/qbo-paperwork-lines.ts";

const [org, lostReference] = Deno.args;
const gateway = "http://127.0.0.1:58941";
if (Deno.env.get("SUPABASE_URL") !== gateway || Deno.env.get("QBO_USE_SANDBOX") !== "true") {
  throw Error("Expected isolated loopback environment");
}
const nativeFetch = globalThis.fetch;
const company = "/v3/company/991/";
const items = ["Labor", "Travel", "Mileage", "Parts", "Shop Supplies", "Fees"];
const invoices = new Map<string, ReturnType<typeof simulate>>();
let attempts = 0;
let checks = 0;
let dropped = 0;

function simulate(payload: ReturnType<typeof invoicePayload>, index: number) {
  const total = payload.Line.reduce((sum, l) => sum + Math.round(l.Amount * 100), 0) / 100;
  return {
    ...payload,
    Id: String(87000 + index + 1),
    SyncToken: "0",
    TotalAmt: total,
    Balance: total,
    TxnTaxDetail: { TotalTax: 0 },
    MetaData: { LastUpdatedTime: new Date().toISOString() },
    Line: payload.Line.map((line, i) => ({ ...line, Id: String(i + 1) })),
  };
}

globalThis.fetch = async (input, init) => {
  const req = new Request(input, init);
  const url = new URL(req.url);
  if (url.origin === gateway) return await nativeFetch(req);
  if (
    url.origin !== "https://sandbox-quickbooks.api.intuit.com" ||
    !url.pathname.startsWith(company) ||
    req.headers.get("Authorization") !== "Bearer fixture-access"
  ) throw Error("No external traffic permitted");
  const route = url.pathname.slice(company.length);
  if (req.method === "GET") {
    if (route === "companyinfo/991") {
      return Response.json({
        CompanyInfo: { CompanyName: "EquipQR Training (simulated)", Id: "1", Country: "US" },
      });
    }
    if (route === "customer/101") {
      return Response.json({
        Customer: {
          Id: "101",
          DisplayName: "EquipQR Preview Sandbox QA",
          Active: true,
          Taxable: false,
          CurrencyRef: { value: "USD" },
        },
      });
    }
    if (route === "query") {
      const query = url.searchParams.get("query") ?? "";
      const name = query.match(
        /^SELECT \* FROM Item WHERE Name = '([^']+)' AND Active = true MAXRESULTS 2$/,
      )?.[1];
      if (name && items.includes(name)) {
        return Response.json({
          QueryResponse: {
            Item: [{
              Id: String(items.indexOf(name) + 11),
              Name: name,
              Active: true,
              Taxable: ["Parts", "Shop Supplies"].includes(name),
              Type: name === "Parts" ? "NonInventory" : "Service",
            }],
          },
        });
      }
      const number = query.match(
        /^SELECT \* FROM Invoice WHERE DocNumber = '(EQ-[\dA-F]{18})' MAXRESULTS 2$/,
      )?.[1];
      if (number) {
        checks++;
        return Response.json({
          QueryResponse: { Invoice: [...invoices.values()].filter((i) => i.DocNumber === number) },
        });
      }
    }
  }
  if (req.method === "POST" && route === "invoice") {
    attempts++;
    const requestId = url.searchParams.get("requestid");
    const payload: ReturnType<typeof invoicePayload> = await req.json();
    if (
      !requestId || !requestId.startsWith("eq-paper-") || payload.CustomerRef.value !== "101" ||
      payload.EmailStatus !== "NotSet" || payload.AllowOnlineCreditCardPayment ||
      payload.AllowOnlineACHPayment ||
      !payload.Line.every((l) =>
        Math.round(l.SalesItemLineDetail.Qty * l.SalesItemLineDetail.UnitPrice * 100 + 1e-7) ===
          Math.round(l.Amount * 100)
      )
    ) {
      return Response.json({ Fault: { type: "ValidationFault", Error: [{ code: "2010" }] } }, {
        status: 400,
      });
    }
    if (!invoices.has(requestId)) {
      const invoice = simulate(payload, invoices.size);
      invoices.set(requestId, invoice);
      if (
        !dropped && lostReference &&
        invoice.CustomerMemo.value.split(" | ")[0] === "Paper " + lostReference
      ) {
        dropped++;
        throw Error("Simulated lost invoice response");
      }
    }
    return Response.json({ Invoice: invoices.get(requestId) });
  }
  return new Response("Unrecognized fixture request", { status: 404 });
};

const { withCorrelationId } = await import("../../supabase/functions/_shared/supabase-clients.ts");
const {
  createQuickBooksServiceSupabaseClient,
  handleQuickBooksCorsPreflight,
  loadQuickBooksFunctionSecrets,
} = await import("../../supabase/functions/_shared/quickbooks-function-bootstrap.ts");
const { handleQuickBooksExportInvoice } = await import(
  "../../supabase/functions/quickbooks-export-invoice/qbo-export-handler.ts"
);
const secrets = loadQuickBooksFunctionSecrets("quickbooks-export-invoice");
const supabaseClient = createQuickBooksServiceSupabaseClient(
  secrets.supabaseUrl,
  secrets.supabaseServiceKey,
);

Deno.serve(
  { hostname: "127.0.0.1", port: 58945 },
  withCorrelationId(async (req, ctx) => {
    const url = new URL(req.url);
    if (req.method === "GET" && url.pathname === "/health") {
      return Response.json({ simulated: true });
    }
    if (req.method === "GET" && url.pathname === "/stats") {
      return Response.json({
        attempts,
        checks,
        dropped,
        invoices: [...invoices.values()],
      });
    }
    const { corsHeaders, preflightResponse } = handleQuickBooksCorsPreflight(req);
    if (preflightResponse) return preflightResponse;
    if (req.method !== "POST" || !url.pathname.endsWith("/quickbooks-export-invoice")) {
      return new Response(null, { status: 404 });
    }
    const body = await req.clone().json();
    if (
      body.organizationId !== org ||
      !["paperwork_review", "paperwork_export", "paperwork_check"].includes(body.action)
    ) {
      return new Response(null, { status: 403 });
    }
    return await handleQuickBooksExportInvoice(
      { req, ctx, corsHeaders, secrets, supabaseClient },
      () => {},
    );
  }),
);
