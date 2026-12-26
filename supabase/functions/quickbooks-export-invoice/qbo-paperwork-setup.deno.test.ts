import { assert, assertEquals, assertMatch } from "jsr:@std/assert@1";
import { createClient } from "npm:@supabase/supabase-js@2.45.0";

// This suite imports the real handler in its own Deno test isolate. Production
// never accepts a test host, synthetic bearer or alternate credential source.
const previousBase = Deno.env.get("QBO_API_BASE");
const previousSandbox = Deno.env.get("QBO_USE_SANDBOX");
Deno.env.delete("QBO_API_BASE");
Deno.env.set("QBO_USE_SANDBOX", "true");
const { handleQuickBooksExportInvoice } = await import("./qbo-export-handler.ts");
if (previousBase !== undefined) Deno.env.set("QBO_API_BASE", previousBase);
if (previousSandbox !== undefined) Deno.env.set("QBO_USE_SANDBOX", previousSandbox);
else Deno.env.delete("QBO_USE_SANDBOX");
const org = "00000000-0000-4000-8000-000000000001";
const actor = "00000000-0000-4000-8000-000000000002";
const item = { type: "item", kind: "supply", taxable: false };
const customer = {
  type: "customer",
  name: "QA - Training Mill",
  taxable: true,
  address: { line1: "100 Sample Road", city: "Austin", state: "TX", postalCode: "78701" },
};

function fixture() {
  const controls = {
    role: "owner",
    manager: true,
    realm: "991",
    company: "Training",
    activeIncome: true,
    drop: false,
  };
  const records: Record<string, unknown>[] = [];
  const writes: Record<string, unknown>[] = [];
  const reads: string[] = [];
  const claims = new Map<string, Record<string, unknown>>();
  const api = "http://127.0.0.1:51432";
  const database: typeof fetch = async (input, init) => {
    const req = new Request(input, init);
    const path = new URL(req.url).pathname;
    if (path === "/auth/v1/user") return Response.json({ id: actor });
    if (path === "/rest/v1/organization_members") {
      return Response.json([
        { organization_id: org, user_id: actor, status: "active", role: controls.role },
      ]);
    }
    if (path === "/rest/v1/rpc/can_user_manage_quickbooks") return Response.json(controls.manager);
    if (path === "/rest/v1/quickbooks_credentials") {
      return Response.json({
        id: "cred",
        organization_id: org,
        realm_id: controls.realm,
      });
    }
    if (path === "/rest/v1/rpc/checkout_quickbooks_pair") {
      return Response.json({ state: "ready", access: "training" });
    }
    if (path === "/rest/v1/mutation_receipts") {
      const key = new URL(req.url).searchParams.get("request_key")?.slice(3) ?? "";
      const claim = claims.get(key);
      if (req.method === "POST") {
        const inserted = await req.json();
        if (claims.has(inserted.request_key)) {
          return Response.json({ code: "23505", message: "duplicate" }, { status: 409 });
        }
        claims.set(inserted.request_key, { ...inserted, result: {} });
      } else if (req.method === "PATCH") {
        Object.assign(claim ?? {}, await req.json());
      } else if (req.method === "GET") {
        if (req.headers.get("Accept")?.includes("object+json")) return Response.json(claim);
        return Response.json(claim ? [claim] : []);
      }
      return new Response(null, { status: 204 });
    }
    throw Error("Unexpected database operation");
  };
  const supabaseClient = createClient(api, "fixture", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: database },
  });
  const provider: typeof fetch = async (input, init) => {
    const req = new Request(input, init);
    const url = new URL(req.url);
    if (
      url.origin !== "https://sandbox-quickbooks.api.intuit.com" ||
      !url.pathname.startsWith("/v3/company/991/") ||
      req.headers.get("authorization") !== "Bearer training"
    ) {
      throw Error("No external requests permitted");
    }
    if (req.method === "GET") {
      reads.push(url.pathname);
      if (url.pathname.endsWith("/companyinfo/991")) {
        return Response.json({ CompanyInfo: { CompanyName: controls.company } });
      }
      if (url.pathname.endsWith("/account/65")) {
        return Response.json({
          Account: {
            Id: "65",
            Name: "Sales",
            Active: controls.activeIncome,
            AccountType: "Income",
          },
        });
      }
      const query = url.searchParams.get("query") ?? "";
      if (!query.includes("Active IN (true,false)")) throw Error("Missing inactive search");
      if (query.includes("Name = 'Labor'")) {
        return Response.json({
          QueryResponse: {
            Item: [{
              Name: "Labor",
              Type: "Service",
              Active: true,
              IncomeAccountRef: { value: "65" },
            }],
          },
        });
      }
      const table = query.includes("FROM Item") ? "Item" : "Customer";
      const rows = records.filter((r) => table === "Item" ? !!r.Name : !!r.DisplayName);
      return Response.json({ QueryResponse: { [table]: rows } });
    }
    if (!url.searchParams.get("requestid")?.startsWith("eq-setup-")) {
      throw Error("Missing request ID");
    }
    const payload = await req.json();
    writes.push(payload);
    if (controls.drop) throw Error("Simulated timeout");
    const row = { ...payload, Id: String(404 + records.length), Active: true };
    records.push(row);
    return Response.json({ [url.pathname.endsWith("/item") ? "Item" : "Customer"]: row });
  };
  async function step(target: unknown, fingerprint?: string, authenticated = true) {
    const req = new Request(api + "/functions/v1/quickbooks-export-invoice", {
      method: "POST",
      headers: authenticated ? { authorization: "Bearer employee-token" } : {},
      body: JSON.stringify({
        action: fingerprint ? "paperwork_setup_confirm" : "paperwork_setup_review",
        organizationId: org,
        realmId: "991",
        target,
        fingerprint,
      }),
    });
    const original = globalThis.fetch;
    try {
      globalThis.fetch = provider;
      const response = await handleQuickBooksExportInvoice({
        req,
        ctx: { correlationId: "fixture" },
        corsHeaders: {},
        supabaseClient,
        secrets: {
          clientId: "test",
          clientSecret: "test",
          supabaseUrl: api,
          supabaseServiceKey: "fixture",
        },
      }, () => {});
      return { status: response.status, body: await response.json() };
    } finally {
      globalThis.fetch = original;
    }
  }
  return { controls, records, writes, reads, step };
}

Deno.test("sandbox setup denies anonymous, admin, missing manager grant and changed company before writing", async () => {
  const app = fixture();
  assertEquals((await app.step(item, undefined, false)).status, 401);
  app.controls.role = "admin";
  assertEquals((await app.step(item)).status, 403);
  app.controls.role = "owner";
  app.controls.manager = false;
  assertEquals((await app.step(item)).status, 403);
  app.controls.manager = true;
  app.controls.realm = "992";
  assertEquals((await app.step(item)).status, 409);
  assertEquals(app.reads, []);
  app.controls.realm = "991";
  const review = await app.step(item);
  assertEquals(review.status, 200);
  app.controls.company = "Other";
  assertEquals((await app.step(item, review.body.setup.fingerprint)).status, 409);
  app.controls.company = "Training";
  app.controls.role = "member";
  assertEquals((await app.step(item, review.body.setup.fingerprint)).status, 403);
  assertEquals(app.writes, []);
});

Deno.test("sandbox creates only a reviewed service item against verified income and returns the same ID on replay", async () => {
  const app = fixture();
  const malicious = { ...item, name: "Changed", incomeId: "123", UnitPrice: 130 };
  const review = await app.step(malicious);
  assertEquals(review.status, 200);
  const { name, incomeId, fingerprint } = review.body.setup;
  assertEquals(name, "Shop Supplies");
  assertEquals(incomeId, "65");
  assertEquals(app.writes, []);
  assertEquals((await app.step({ ...item, taxable: true }, fingerprint)).status, 409);
  const result = await app.step(malicious, fingerprint);
  assertEquals(result.body.setup.id, "404");
  assertEquals((await app.step(item, fingerprint)).body.setup.id, "404");
  assertEquals(app.writes, [{
    Name: "Shop Supplies",
    Type: "Service",
    Taxable: false,
    IncomeAccountRef: { value: "65" },
  }]);
  assertEquals((await app.step(item)).status, 409);
});

Deno.test("sandbox customer setup requires synthetic identity and US address, excluding mail and updates", async () => {
  const app = fixture();
  assertEquals((await app.step({ ...customer, name: "Existing customer" })).status, 409);
  assertEquals(
    (await app.step({ ...customer, address: { ...customer.address, state: "?" } })).status,
    409,
  );
  const review = await app.step(customer);
  assertEquals(review.status, 200);
  const result = await app.step(
    { ...customer, email: "not-forwarded", Id: "101" },
    review.body.setup.fingerprint,
  );
  assertEquals(result.body.setup.id, "404");
  assertEquals(app.writes.length, 1);
  const written = app.writes[0];
  assertEquals(Object.keys(written).sort(), ["BillAddr", "DisplayName", "ShipAddr", "Taxable"]);
  assertEquals(written.DisplayName, customer.name);
  assertEquals(written.BillAddr, written.ShipAddr);
  assertEquals(written.Taxable, true);
});

Deno.test("sandbox denies inactive duplicates, unusable accounts and second attempts after an uncertain write", async () => {
  const app = fixture();
  app.records.push({ Name: "Shop Supplies", Active: false });
  assertEquals((await app.step(item)).status, 409);
  app.records.length = 0;
  app.controls.activeIncome = false;
  assertEquals((await app.step(item)).status, 409);
  app.controls.activeIncome = true;
  const review = await app.step(item);
  app.controls.drop = true;
  const unknown = await app.step(item, review.body.setup.fingerprint);
  assertMatch(unknown.body.error, /No second request/);
  assertEquals((await app.step(item, review.body.setup.fingerprint)).status, 409);
  assertEquals(app.writes.length, 1);
  assert(app.reads.length > 0);
});

Deno.test("a customer uses a distinct durable claim from the preceding service setup in the same sandbox", async () => {
  const app = fixture();
  const itemReview = (await app.step(item)).body.setup;
  const itemReceipt = await app.step(item, itemReview.fingerprint);
  assertEquals(itemReceipt.body.setup.id, "404");
  const customerReview = (await app.step(customer)).body.setup;
  const customerReceipt = await app.step(customer, customerReview.fingerprint);
  assertEquals(customerReceipt.body.setup.id, "405");
  assertEquals((await app.step(item, itemReview.fingerprint)).body.setup.id, "404");
  assertEquals((await app.step(customer, customerReview.fingerprint)).body.setup.id, "405");
  assertEquals(app.writes.length, 2);
});
