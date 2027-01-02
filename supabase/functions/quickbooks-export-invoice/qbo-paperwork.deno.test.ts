import { assert, assertEquals, assertMatch, assertThrows } from "jsr:@std/assert@1";
import { createClient } from "npm:@supabase/supabase-js@2.45.0";
import { QBO_API_BASE, QBO_ENVIRONMENT } from "../_shared/quickbooks-config.ts";
import { handleQuickBooksExportInvoice } from "./qbo-export-handler.ts";
import {
  expectedInvoice,
  invoicePayload,
  PaperworkError,
  readPaper,
  verifyInvoice,
} from "./qbo-paperwork-lines.ts";

const org = "10000000-0000-4000-8000-000000000001";
const actor = "20000000-0000-4000-8000-000000000002";
const id = "30000000-0000-4000-8000-000000000003";
const payer = "EquipQR Preview Sandbox QA";
const group = {
  Id: "55",
  Name: "Verified district",
  Taxable: true,
  Active: true,
  TaxGroup: true,
  SyncToken: "2",
};
const destination = {
  Line1: "10 Test Road",
  Line2: "Unit B",
  City: "Austin",
  CountrySubDivisionCode: "TX",
  PostalCode: "78701",
  Country: "US",
};
const labor = {
  id: "L",
  kind: "labor",
  description: "Forklift service",
  quantity: 45,
  unit: "min",
  priceCents: 9600,
  priceSource: "shop",
  usage: "none",
};
const oil = {
  id: "O",
  kind: "part",
  description: "15W-40",
  quantity: 1,
  unit: "gal",
  priceCents: 1840,
  priceSource: "shop",
  usage: "stock",
};
const filter = { ...oil, id: "F", description: "Filter", unit: "each", priceCents: 2450 };
const supplies = {
  ...filter,
  id: "S",
  kind: "supply",
  description: "Shop supplies",
  priceCents: 475,
  usage: "outside",
};
const paper = {
  reference: "QA-26B",
  disposition: "invoice",
  holds: [],
  lines: [oil, labor, supplies],
  serviceDate: "2026-12-25",
  invoiceDate: "2026-12-26",
  dueDate: "2027-01-25",
};
const slip = { id, revision: 1, state: "draft", paper, totalCents: 9515 };

Deno.test("printed customer note uses reviewed identifiers, never internal notes or cost evidence", () => {
  const details = {
    ...paper,
    po: "PO-775",
    equipment: "Case 580SN",
    serial: "unit #6",
    meter: 4748.5,
    approximate: true,
    customerSummary: "Tire delivery",
    notes: "internal repair note",
    reviewNote: "supplier cost",
    source: { work_type: "private", raw_tech_notes: "do not share" },
  };
  assertEquals(
    readPaper({ paper: details }).memo,
    "Paper QA-26B | PO PO-775 | Service 2026-12-25 | Case 580SN | Unit #6 | Meter approx. 4748.5 | Tire delivery",
  );
  assertEquals(
    readPaper({ paper: { ...paper, serial: "000015", meter: 0 } }).memo,
    "Paper QA-26B | Service 2026-12-25 | ID 000015 | Meter 0",
  );
  assertThrows(() => readPaper({ paper: { ...paper, customerSummary: "a".repeat(101) } }), PaperworkError);
  assertThrows(() => readPaper({ paper: { ...paper, equipment: "a".repeat(1000) } }), PaperworkError);
});

Deno.test("customer descriptions expand shop shorthand without rewriting units or evidence", () => {
  for (const [description, expected] of [
    ["18in wiper blade from shop stock", "18in wiper blade"],
    ["Front Idler Assy", "Front Idler Assembly"],
    ["env fee", "Environmental fee"],
    ["AW46 hyd oil", "AW46 hydraulic oil"],
    ["3/4in hyd hose", "3/4in hydraulic hose"],
    ["ASSY-112 from shop stockroom", "ASSY-112 from shop stockroom"],
  ]) {
    const line = { ...oil, description };
    const draft = readPaper({ paper: { ...paper, lines: [line] } });
    assertEquals(draft.lines[0].description, "Part - " + expected + " (" + oil.unit + ")");
    assertEquals(line.description, description);
  }
});

function fixtureInvoice(
  lines: Array<typeof labor & { waived?: boolean; evidence?: string }>,
  taxable = false,
  ceilingCents?: number,
) {
  const source = readPaper({ paper: { ...paper, lines, ceilingCents } });
  const items = new Map(
    source.lines.map((l, i) => [l.item, { id: String(i + 1), taxable: l.id === "O" }]),
  );
  return expectedInvoice(
    source,
    id,
    "101",
    taxable,
    items,
    taxable ? { mode: "manual", id: group.Id, name: group.Name } : undefined,
  );
}

function responseInvoice(payload: ReturnType<typeof invoicePayload>, tax = 0) {
  const total = (payload.Line.reduce((sum, l) => sum + Math.round(l.Amount * 100), 0) + tax) / 100;
  return {
    ...payload,
    Id: "1010",
    SyncToken: "0",
    TotalAmt: total,
    Balance: total,
    TxnTaxDetail: { ...payload.TxnTaxDetail, TotalTax: tax / 100 },
    Line: payload.Line.map((line, i) => ({ ...line, Id: String(i + 1) })),
  };
}

Deno.test("paperwork presents the charge type and unit once for pre-labelled notes", () => {
  const source = readPaper({
    paper: {
      ...paper,
      lines: [
        { ...labor, description: "Labor - Forklift service" },
        { ...oil, description: "15W-40 (gal)" },
      ],
    },
  });
  assertEquals(source.lines.map((line) => line.description), [
    "Labor - Forklift service (45 min at $96.00/hr)",
    "Part - 15W-40 (gal)",
  ]);
});

Deno.test("paperwork preserves all eight QA charges, minutes, stock units and day boundaries", () => {
  const sheets = [
    fixtureInvoice([{ ...labor, quantity: 75 }, { ...oil, quantity: 2 }, filter]),
    fixtureInvoice(paper.lines),
    fixtureInvoice([{ ...labor, quantity: 30 }, { ...filter, priceCents: 8600 }]),
  ];
  assertEquals(sheets.map((s) => s.subtotalCents), [18130, 9515, 13400]);
  const payloads = sheets.map((s) => invoicePayload(s, "test"));
  assertEquals(payloads.flatMap((p) => p.Line.map((l) => l.Amount)), [
    120,
    36.8,
    24.5,
    18.4,
    72,
    4.75,
    48,
    86,
  ]);
  assertEquals(payloads.flatMap((p) => p.Line.map((l) => l.SalesItemLineDetail.Qty)), [
    1.25,
    2,
    1,
    1,
    0.75,
    1,
    0.5,
    1,
  ]);
  for (const p of payloads) {
    assertEquals(p.TxnDate, paper.invoiceDate);
    assertEquals(p.DueDate, paper.dueDate);
    assertEquals(p.EmailStatus, "NotSet");
    assertEquals(p.AllowOnlineCreditCardPayment, false);
    assertEquals(p.AllowOnlineACHPayment, false);
    assert(!("BillEmail" in p));
    assert(p.Line.every((l) => l.SalesItemLineDetail.ServiceDate === paper.serviceDate));
  }
});

Deno.test("paperwork keeps distinct 40 minute, travel, mileage and fee lines, excluding replenishment and waivers", () => {
  const invoice = fixtureInvoice([
    { ...labor, quantity: 40 },
    { ...labor, id: "T", kind: "travel", quantity: 30 },
    { ...supplies, id: "M", kind: "mileage", unit: "mi", quantity: 3.5, priceCents: 71 },
    { ...supplies, id: "R", kind: "fee", priceCents: 300 },
    { ...oil, usage: "restock" },
    { ...filter, waived: true },
  ]);
  assertEquals(invoice.lines.map((l) => [l.qty, l.amountCents]), [[40, 6400], [0.5, 4800], [
    3.5,
    249,
  ], [1, 300]]);
  assertEquals(invoice.lines[0].rate, 1.6);
  assertMatch(invoice.lines[0].description, /40 min/);
});

Deno.test("paperwork blocks missing evidence, invalid totals and unresolved tax-inclusive caps", () => {
  for (
    const diff of [
      { holds: ["PO"] },
      { disposition: "internal" },
      { invoiceDate: "2026-02-29" },
      { dueDate: "2025-01-01" },
      { lines: [labor, labor] },
      { lines: [{ ...labor, quantity: 0 }] },
      { lines: [{ ...labor, priceCents: null }] },
      { lines: [{ ...oil, priceSource: "" }] },
      { approvedCents: 9514 },
      { ceilingCents: 9514 },
    ]
  ) assertThrows(() => readPaper({ paper: { ...paper, ...diff } }), PaperworkError);
  assertThrows(() => readPaper({ ...slip, totalCents: 9516 }), PaperworkError);
  assertThrows(() => fixtureInvoice(paper.lines, true, 9515), PaperworkError);
  assertEquals(fixtureInvoice(paper.lines, false, 9515).subtotalCents, 9515);
});

Deno.test("paperwork verifies payer, tax, payment status, service rows and the original dispatch marker", () => {
  const expected = fixtureInvoice(paper.lines, true);
  const invoice = responseInvoice(invoicePayload(expected, "proof"), 150);
  const result = verifyInvoice(expected, "proof", invoice);
  assertEquals(result.receipt, {
    id: "1010",
    number: expected.number,
    totalCents: 9665,
    taxCents: 150,
  });
  assertEquals(result.lineIds, { O: "1", L: "2", S: "3" });
  const changed = structuredClone(invoice.Line);
  changed[0].SalesItemLineDetail.Qty++;
  for (
    const diff of [
      { PrivateNote: "wrong" },
      { CustomerMemo: undefined },
      { CustomerMemo: { value: "changed after review" } },
      { DocNumber: "wrong" },
      { CustomerRef: { value: "201" } },
      { TxnDate: "2026-12-25" },
      { DueDate: "2026-12-26" },
      { EmailStatus: "EmailSent" },
      { AllowOnlineCreditCardPayment: true },
      { Balance: 0 },
      { TotalAmt: 99.99 },
      { TxnTaxDetail: null },
      { Line: changed },
      { Line: invoice.Line.slice(1) },
    ]
  ) assertThrows(() => verifyInvoice(expected, "proof", { ...invoice, ...diff }), PaperworkError);
  const exempt = fixtureInvoice(paper.lines, false);
  assertThrows(
    () => verifyInvoice(exempt, "proof", responseInvoice(invoicePayload(exempt, "proof"), 150)),
    PaperworkError,
  );
});

// Drive the production handler through bearer validation, real Supabase client
// request serialization, review, claim, accounting transport and receipt.
function setup() {
  const controls = {
    denied: false,
    issue: "",
    customerName: payer,
    customerTaxable: false as boolean | null,
    itemType: "Service",
    missingItem: "",
    tax: 0,
    taxableCategory: "Parts",
    preferences: { UsingSalesTax: true } as Record<string, unknown> | null,
    defaultTaxCode: { value: group.Id, name: group.Name } as Record<string, unknown> | null,
    group: { ...group } as Record<string, unknown> | null,
    shipping: { ...destination, Id: "99", Lat: "0" } as Record<string, unknown> | null,
    returnedCode: "match" as "match" | "wrong" | "missing",
    wrongAddress: false,
    legacyClaim: false,
    simulatedTaxRateBps: 0,
    taxDiscrepancyCents: 0,
    correctedTaxCents: null as number | null,
    realm: "991",
    loseClaim: false,
    loseFinish: false,
    hidden: false,
    mode: "ok" as "ok" | "drop" | "reject" | "duplicate" | "mismatch",
  };
  const actions: string[] = [];
  const actors: string[] = [];
  const accounting: string[] = [];
  const posts: ReturnType<typeof invoicePayload>[] = [];
  let document: ReturnType<typeof responseInvoice> | undefined;
  let claim: Record<string, unknown> | undefined;
  const current: typeof slip & { invoice?: unknown; failure?: string } = structuredClone(slip);
  const api = "http://127.0.0.1:51234";
  const secrets = {
    supabaseUrl: api,
    supabaseServiceKey: "fake",
    clientId: "test",
    clientSecret: "test",
  };
  const database: typeof fetch = async (input, init) => {
    const req = new Request(input, init);
    const { pathname } = new URL(req.url);
    if (pathname === "/auth/v1/user") return Response.json({ id: actor });
    if (pathname === "/rest/v1/organization_members") {
      return Response.json([{ organization_id: org }]);
    }
    if (pathname === "/rest/v1/work_orders") {
      return Response.json({ id, organization_id: org, quickbooks_sync_excluded: true });
    }
    if (pathname === "/rest/v1/quickbooks_credentials") {
      return Response.json({
        id,
        organization_id: org,
        realm_id: controls.realm,
      });
    }
    if (pathname === "/rest/v1/rpc/checkout_quickbooks_pair") {
      return Response.json({ state: "ready", access: "token" });
    }
    if (pathname !== "/rest/v1/rpc/paperwork_invoice") throw Error("Unexpected database request");
    const { p_action, p_actor, p_data } = await req.json();
    actions.push(p_action);
    actors.push(p_actor);
    if (controls.denied) {
      return Response.json({ message: "private record", code: "42501" }, { status: 403 });
    }
    if (controls.issue) {
      return Response.json({ message: controls.issue, code: "P0001" }, { status: 400 });
    }
    if (p_action === "issue") current.failure = p_data.reason;
    if (p_action === "ready") delete current.failure;
    let acquired = false;
    if (p_action === "claim") {
      if (!claim && !controls.loseClaim) {
        acquired = true;
        if (controls.legacyClaim) delete p_data.expected.salesTax;
        claim = p_data;
      }
      current.state = "pending";
      current.revision++;
    } else if (p_action === "finish") {
      current.state = "posted";
      current.invoice = p_data.receipt;
      current.revision++;
      if (controls.loseFinish) {
        return Response.json({ message: "lost acknowledgement" }, { status: 500 });
      }
    } else if (p_action === "uncertain" && current.state === "pending") {
      current.state = "check";
      current.failure = p_data.reason;
      current.revision++;
    } else if (p_action === "rejected") {
      current.state = "ready";
      claim = undefined;
      current.revision++;
    }
    return Response.json({ slip: current, payer, customerId: "101", claim, acquired });
  };
  const supabaseClient = createClient(api, secrets.supabaseServiceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: database },
  });
  const provider: typeof fetch = async (input, init) => {
    const req = new Request(input, init);
    const url = new URL(req.url);
    if (
      url.origin !== QBO_API_BASE || !url.pathname.startsWith("/v3/company/") ||
      req.headers.get("Authorization") !== "Bearer token"
    ) throw Error("Unexpected accounting request");
    accounting.push(req.method + " " + url.pathname);
    const query = url.searchParams.get("query");
    if (query?.includes("FROM Item")) {
      const name = query.match(/Name = '([^']+)'/)?.[1];
      if (name === controls.missingItem) return Response.json({ QueryResponse: {} });
      return Response.json({
        QueryResponse: {
          Item: [
            {
              Id: String(name?.length),
              Name: name,
              Active: true,
              Taxable: name === controls.taxableCategory,
              Type: controls.itemType,
            },
          ],
        },
      });
    }
    if (query?.includes("FROM Invoice")) {
      if (document && controls.correctedTaxCents !== null) {
        document = responseInvoice(posts[0], controls.correctedTaxCents);
        document.SyncToken = "1";
      }
      const matches = document && !controls.hidden && query.includes(document.DocNumber)
        ? [document]
        : [];
      return Response.json({ QueryResponse: { Invoice: matches } });
    }
    if (url.pathname.includes("/companyinfo/")) {
      return Response.json({ CompanyInfo: { CompanyName: "Training" } });
    }
    if (req.method === "GET" && url.pathname.endsWith("/preferences")) {
      return Response.json({ Preferences: { TaxPrefs: controls.preferences } });
    }
    if (req.method === "GET" && url.pathname.endsWith("/taxcode/55")) {
      return Response.json({ TaxCode: controls.group });
    }
    if (url.pathname.endsWith("/customer/101")) {
      return Response.json({
        Customer: {
          Id: "101",
          DisplayName: controls.customerName,
          Active: true,
          Taxable: controls.customerTaxable,
          DefaultTaxCodeRef: controls.defaultTaxCode,
          ShipAddr: controls.shipping,
          BillAddr: { ...destination, Line1: "Unrelated billing address" },
        },
      });
    }
    if (req.method !== "POST" || url.searchParams.get("requestid") !== "eq-paper-" + id) {
      throw Error("Unexpected write");
    }
    const payload: ReturnType<typeof invoicePayload> = await req.json();
    posts.push(payload);
    if (controls.mode === "reject" || controls.mode === "duplicate") {
      return Response.json({
        Fault: {
          type: "ValidationFault",
          Error: [
            { code: controls.mode === "reject" ? "2010" : "6140" },
          ],
        },
      }, { status: 400 });
    }
    // Simulate US tax on taxable lines only when the payload carries the
    // verified manual group or an automatic tax destination.
    const taxableCents = payload.Line
      .filter((line) => line.SalesItemLineDetail.TaxCodeRef.value === "TAX")
      .reduce((sum, line) => sum + Math.round(line.Amount * 100), 0);
    const taxTriggered = controls.preferences?.PartnerTaxEnabled === true
      ? !!payload.ShipAddr
      : payload.TxnTaxDetail?.TxnTaxCodeRef.value === group.Id;
    const tax = controls.simulatedTaxRateBps
      ? taxTriggered ? Math.round(taxableCents * controls.simulatedTaxRateBps / 10000) : 0
      : controls.tax;
    document = responseInvoice(structuredClone(payload), tax);
    document.TxnTaxDetail.TotalTax = (tax + controls.taxDiscrepancyCents) / 100;
    if (controls.returnedCode === "missing") delete document.TxnTaxDetail.TxnTaxCodeRef;
    if (controls.returnedCode === "wrong") document.TxnTaxDetail.TxnTaxCodeRef = { value: "56" };
    if (controls.wrongAddress && document.ShipAddr) document.ShipAddr.City = "Dallas";
    if (controls.mode === "drop") throw Error("Lost reply");
    if (controls.mode === "mismatch") document.Line[0].SalesItemLineDetail.Qty++;
    return Response.json({ Invoice: document });
  };

  async function send(action: string, extra: Record<string, unknown> = {}, authenticated = true) {
    const headers = new Headers({ "Content-Type": "application/json" });
    if (authenticated) headers.set("Authorization", "Bearer employee-token");
    const req = new Request(api + "/functions/v1/quickbooks-export-invoice", {
      method: "POST",
      headers,
      body: JSON.stringify({ action, organizationId: org, id, revision: 1, ...extra }),
    });
    const original = globalThis.fetch;
    try {
      globalThis.fetch = provider;
      const result = await handleQuickBooksExportInvoice({
        req,
        ctx: { correlationId: "test" },
        corsHeaders: {},
        secrets,
        supabaseClient,
      }, () => {});
      return { status: result.status, body: await result.json() };
    } finally {
      globalThis.fetch = original;
    }
  }
  async function review() {
    const result = await send("paperwork_review");
    assertEquals(result.status, 200);
    assertEquals(result.body.review.subtotalCents, 9515);
    assertEquals(result.body.review.customerMemo, readPaper(current).memo);
    assertEquals(
      result.body.review.descriptions,
      readPaper(current).lines.map(({ id, description }) => ({ id, description })),
    );
    return { fingerprint: result.body.review.fingerprint };
  }
  return { controls, actions, actors, accounting, posts, current, send, review };
}

Deno.test("paperwork requires a real bearer and RPC grant, and legacy export refuses managed jobs", async () => {
  const app = setup();
  assertEquals((await app.send("paperwork_review", {}, false)).status, 401);
  assertEquals(app.actions, []);
  app.controls.denied = true;
  for (const action of ["paperwork_review", "paperwork_export", "paperwork_check"]) {
    const response = await app.send(action, { p_actor: "owner" });
    assertEquals(response.status, 403);
    assert(!JSON.stringify(response.body).includes("private record"));
  }
  assertEquals(app.actors, [actor, actor, actor]);
  assertEquals((await app.send("export", { work_order_id: id })).status, 409);
  assertEquals(app.accounting, []);
});

Deno.test("paperwork rejects wrong customer, unknown tax, inventory double issue and stale confirmations", async () => {
  const app = setup();
  const confirmed = await app.review();
  app.controls.customerName = "Other";
  assertEquals((await app.send("paperwork_review")).status, 409);
  app.controls.customerName = payer;
  app.controls.customerTaxable = null;
  assertEquals((await app.send("paperwork_review")).status, 409);
  app.controls.customerTaxable = true;
  assertEquals((await app.send("paperwork_export", confirmed)).status, 409);
  app.controls.customerTaxable = false;
  app.controls.itemType = "Inventory";
  assertEquals((await app.send("paperwork_review")).status, 409);
  app.controls.itemType = "Service";
  app.controls.realm = "992";
  assertEquals((await app.send("paperwork_export", confirmed)).status, 409);
  app.controls.realm = "991";
  app.current.paper.serviceDate = "2026-12-24";
  assertEquals((await app.send("paperwork_export", confirmed)).status, 409);
  assertEquals((await app.send("paperwork_export", { ...confirmed, revision: 0 })).status, 409);
  assert(!app.actions.includes("claim"));
  assertEquals(app.posts, []);
});

Deno.test("paperwork exports one exact unsent invoice from the server snapshot and returns its receipt", async () => {
  const app = setup();
  const confirmed = await app.review();
  assertEquals(app.posts.length, 0);
  const result = await app.send("paperwork_export", {
    ...confirmed,
    customerId: "999",
    payer: "Other",
    realmId: "123",
    lines: [],
    totalCents: 1,
    sendEmail: true,
  });
  assertEquals(result.status, 200);
  assertEquals(result.body.slip.state, "posted");
  assertEquals(result.body.slip.invoice, {
    id: "1010",
    number: app.posts[0].DocNumber,
    totalCents: 9515,
    taxCents: 0,
    realmId: "991",
    environment: QBO_ENVIRONMENT,
  });
  assertEquals(app.posts[0].CustomerRef.value, "101");
  assertEquals(app.posts[0].EmailStatus, "NotSet");
  assertEquals(app.posts[0].Line.map((l) => l.Amount), [18.4, 72, 4.75]);
  assertEquals(
    (await app.send("paperwork_export", confirmed)).body.slip.invoice,
    result.body.slip.invoice,
  );
  assertEquals((await app.send("paperwork_check")).body.slip.invoice, result.body.slip.invoice);
  assertEquals(app.posts.length, 1);
  assertEquals(app.actions.filter((a) => a === "claim").length, 1);
});

Deno.test("paperwork requires acquisition, rechecks access after loss and reconciles by GET only", async () => {
  const race = setup();
  race.controls.loseClaim = true;
  assertEquals(
    (await race.send("paperwork_export", await race.review())).body.slip.state,
    "pending",
  );
  assertEquals(race.posts, []);
  const app = setup();
  app.controls.mode = "drop";
  const confirmed = await app.review();
  assertEquals((await app.send("paperwork_export", confirmed)).body.slip.state, "check");
  assertEquals((await app.send("paperwork_export", confirmed)).body.slip.state, "check");
  const reads = app.accounting.length;
  app.controls.denied = true;
  assertEquals((await app.send("paperwork_check")).status, 403);
  app.controls.denied = false;
  app.controls.realm = "992";
  assertEquals((await app.send("paperwork_check")).status, 409);
  assertEquals(app.accounting.length, reads);
  app.controls.realm = "991";
  app.controls.hidden = true;
  assertEquals((await app.send("paperwork_check")).body.slip.state, "check");
  app.controls.hidden = false;
  assertEquals((await app.send("paperwork_check")).body.slip.state, "posted");
  assertEquals(app.accounting.slice(reads), [
    "GET /v3/company/991/query",
    "GET /v3/company/991/query",
  ]);
  assertEquals(app.posts.length, 1);
});

Deno.test("paperwork holds a mismatched or duplicate result and handles lost finish acknowledgements", async () => {
  for (const mode of ["mismatch", "duplicate"] as const) {
    const app = setup();
    app.controls.mode = mode;
    assertEquals((await app.send("paperwork_export", await app.review())).body.slip.state, "check");
    assertEquals((await app.send("paperwork_check")).body.slip.state, "check");
    assert(!app.actions.includes("finish") && !app.actions.includes("rejected"));
  }
  const app = setup();
  app.controls.loseFinish = true;
  assertEquals((await app.send("paperwork_export", await app.review())).body.slip.state, "posted");
  assertEquals(app.posts.length, 1);
});

Deno.test("only definitive validation failure releases the invoice claim", async () => {
  const app = setup();
  app.controls.mode = "reject";
  const confirmed = await app.review();
  assertEquals((await app.send("paperwork_export", confirmed)).status, 409);
  assertEquals(app.current.state, "ready");
  assertEquals(app.actions.at(-1), "rejected");
  assertEquals((await app.send("paperwork_export", confirmed)).status, 409);
  assertEquals(app.posts.length, 1);
});

Deno.test("paperwork shows actionable desk conflicts without echoing unknown provider or database text", async () => {
  const app = setup();
  app.controls.issue = "Shop price changed. Check this line again.";
  assertEquals((await app.send("paperwork_review")).body.error, app.controls.issue);
  app.controls.issue = "Stock is short or moved. Recheck the bin for private notes.";
  const stock = (await app.send("paperwork_review")).body.error;
  assertMatch(stock, /bin/);
  assert(!stock.includes("private"));
  app.controls.issue = "Unrecognized private error details";
  assert(!(await app.send("paperwork_review")).body.error.includes("private"));
  assertEquals(app.accounting, []);
});

Deno.test("owner readiness is scoped, read-only and identifies one missing category", async () => {
  const app = setup();
  app.controls.denied = true;
  assertEquals((await app.send("paperwork_readiness", { teamId: id })).status, 403);
  assertEquals(app.accounting, []);
  app.controls.denied = false;
  app.controls.missingItem = "Shop Supplies";
  const partial = await app.send("paperwork_readiness", { teamId: id, customerId: "808" });
  assertEquals(partial.status, 200);
  const report = partial.body.readiness;
  assertEquals(report.ready, false);
  assertEquals(report.company, "Training");
  assertEquals(report.customerId, "101");
  assertEquals(report.items.length, 6);
  assertEquals(report.items.filter((x: { ready: boolean }) => !x.ready).length, 1);
  assertMatch(
    report.items.find((x: { kind: string }) => x.kind === "supply").issue,
    /add or activate/,
  );
  app.controls.missingItem = "";
  assertEquals((await app.send("paperwork_readiness", { teamId: id })).body.readiness.ready, true);
  app.controls.customerTaxable = null;
  const unknown = (await app.send("paperwork_readiness", { teamId: id })).body.readiness;
  assertEquals(unknown.ready, false);
  assertEquals(unknown.taxStatus, null);
  assertEquals(app.posts, []);
  assert(app.actions.every((action) => action === "readiness"));
});

Deno.test("a setup problem persists on an issued slip and clears after a billing-only retry", async () => {
  const app = setup();
  app.current.state = "ready";
  app.controls.missingItem = "Shop Supplies";
  const review = await app.send("paperwork_review");
  assertEquals(review.status, 409);
  assertEquals(app.current.failure, review.body.error);
  assertMatch(review.body.error, /bookkeeper.*Shop Supplies/);
  assert(!app.actions.includes("claim"));
  app.controls.missingItem = "";
  const confirmed = await app.review();
  assertEquals(app.current.failure, undefined);
  assertEquals((await app.send("paperwork_export", confirmed)).body.slip.state, "posted");
  assertEquals(app.posts.length, 1);
  assertEquals(app.actions.filter((a) => a === "claim").length, 1);
});

Deno.test("core returns need evidence and offset only covered parts with a signed rate", () => {
  const credit = {
    ...supplies,
    id: "C",
    kind: "credit",
    description: "Core return",
    usage: "none",
    priceSource: "paper",
    priceCents: 500,
    evidence: "Return CR-99",
  };
  const expected = fixtureInvoice([...paper.lines, credit]);
  const payload = invoicePayload(expected, "credit");
  const last = payload.Line.at(-1);
  assertEquals(last?.Amount, -5);
  assertEquals(last?.SalesItemLineDetail.Qty, 1);
  assertEquals(last?.SalesItemLineDetail.UnitPrice, -5);
  assertEquals(last?.SalesItemLineDetail.ItemRef, payload.Line[0].SalesItemLineDetail.ItemRef);
  const invoice = responseInvoice(payload);
  assertEquals(verifyInvoice(expected, "credit", invoice).receipt.totalCents, 9015);
  invoice.Line[3].Amount = 5;
  assertThrows(() => verifyInvoice(expected, "credit", invoice), PaperworkError);
  for (
    const diff of [{ usage: "stock" }, { quantity: 2 }, { evidence: "" }, { priceCents: 1900 }]
  ) {
    assertThrows(() => fixtureInvoice([...paper.lines, { ...credit, ...diff }]), PaperworkError);
  }
});

Deno.test("tax exemption mismatches and unresolved gross caps block before claim; explicit pre-tax cap permits verified tax", async () => {
  const app = setup();
  const free = await app.send("paperwork_review");
  assertEquals(free.body.review.taxCents, 0);
  assertEquals(free.body.review.totalCents, 9515);
  app.controls.customerTaxable = true;
  app.controls.tax = 150;
  Object.assign(app.current.paper, { taxTreatment: "exempt" });
  assertEquals((await app.send("paperwork_review")).status, 409);
  Object.assign(app.current.paper, {
    taxTreatment: "taxable",
    ceilingCents: 9515,
    ceilingIncludesTax: true,
  });
  assertEquals((await app.send("paperwork_review")).status, 409);
  assertEquals(app.posts, []);
  assert(!app.actions.includes("claim"));
  Object.assign(app.current.paper, { ceilingIncludesTax: false });
  const review = (await app.send("paperwork_review")).body.review;
  assertEquals(review.taxCents, null);
  assertEquals(review.totalCents, null);
  const posted = await app.send("paperwork_export", { fingerprint: review.fingerprint });
  assertEquals(posted.body.slip.invoice.totalCents, 9665);
  assertEquals(posted.body.slip.invoice.taxCents, 150);
});

Deno.test("production company refuses training setup before any provider lookup", async () => {
  if (QBO_ENVIRONMENT !== "production") return;
  const app = setup();
  for (const action of ["paperwork_setup_review", "paperwork_setup_confirm"]) {
    const result = await app.send(action, {
      realmId: "991",
      target: { type: "item", kind: "supply", taxable: false },
    });
    assertEquals(result.status, 403);
  }
  assertEquals(app.accounting, []);
  assertEquals(app.posts, []);
});

// Only the fee is taxable in this isolated scenario. The rate is synthetic.
function taxableFeeFixture() {
  const app = setup();
  const fee = {
    ...labor,
    id: "fee",
    kind: "fee",
    quantity: 1,
    unit: "each",
    description: "Test fee",
    priceCents: 10000,
  };
  app.current.paper.lines = [labor, fee];
  app.current.totalCents = 17200;
  app.controls.customerTaxable = true;
  app.controls.taxableCategory = "Fees";
  app.controls.simulatedTaxRateBps = 825;
  return app;
}

Deno.test("taxable fee and exempt labor recover the positive simulated provider tax by GET after a lost reply", async () => {
  const app = taxableFeeFixture();
  app.controls.mode = "drop";
  const review = (await app.send("paperwork_review")).body.review;
  assertEquals(review.subtotalCents, 17200);
  assertEquals(review.taxCents, null);
  assertEquals(review.totalCents, null);

  const confirmation = { fingerprint: review.fingerprint };
  const lost = await app.send("paperwork_export", confirmation);
  assertEquals(lost.body.slip.state, "check");
  const payload = app.posts[0];
  assertEquals(
    payload.Line.map((line) => [line.Amount, line.SalesItemLineDetail.TaxCodeRef.value]),
    [[72, "NON"], [100, "TAX"]],
  );
  assertEquals(review.taxStatus, "QuickBooks manual tax · Verified district");
  assertEquals(payload.TxnTaxDetail, { TxnTaxCodeRef: { value: group.Id } });
  assert(!("ShipAddr" in payload));
  assert(!("TotalAmt" in payload));
  assertEquals(payload.EmailStatus, "NotSet");

  // Recovery verifies the original claim, even if today's settings changed.
  app.controls.customerTaxable = false;
  app.controls.preferences = null;
  app.controls.group = null;
  app.controls.simulatedTaxRateBps = 0;
  const before = app.accounting.length;
  const recovered = (await app.send("paperwork_check")).body.slip;
  assertEquals(recovered.state, "posted");
  assertEquals(recovered.invoice.taxCents, 825);
  assertEquals(recovered.invoice.totalCents, 18025);
  assertEquals(recovered.invoice.number, payload.DocNumber);
  assertEquals(
    (await app.send("paperwork_export", confirmation)).body.slip.invoice,
    recovered.invoice,
  );
  assertEquals(app.accounting.slice(before), ["GET /v3/company/991/query"]);
  assertEquals(app.posts.length, 1);
  assertEquals(app.actions.filter((a) => a === "claim" || a === "finish"), ["claim", "finish"]);
});

Deno.test("one cent of disagreement between returned tax and invoice total stays unresolved on recovery", async () => {
  const app = taxableFeeFixture();
  app.controls.taxDiscrepancyCents = 1;
  const review = (await app.send("paperwork_review")).body.review;
  const result = await app.send("paperwork_export", { fingerprint: review.fingerprint });
  assertEquals(result.body.slip.state, "check");
  assertEquals((await app.send("paperwork_check")).body.slip.state, "check");
  assert(!app.actions.includes("finish"));
  assertEquals(app.posts.length, 1);
});

Deno.test("customer exemption overrides the fee item and excludes tax from the receipt", async () => {
  const app = taxableFeeFixture();
  app.controls.customerTaxable = false;
  const review = (await app.send("paperwork_review")).body.review;
  assertEquals(review.taxCents, 0);
  const result = await app.send("paperwork_export", { fingerprint: review.fingerprint });
  assertEquals(app.posts[0].Line.map((l) => l.SalesItemLineDetail.TaxCodeRef.value), [
    "NON",
    "NON",
  ]);
  assertEquals(result.body.slip.invoice.taxCents, 0);
  assertEquals(result.body.slip.invoice.totalCents, 17200);
  assert(!app.accounting.some((req) => req.endsWith("/preferences")));
  assert(!("TxnTaxDetail" in app.posts[0]) && !("ShipAddr" in app.posts[0]));
});

Deno.test("taxable sales require active company preferences and the linked customer's exact manual tax group", async () => {
  for (
    const changes of [
      { preferences: null },
      { preferences: {} },
      { preferences: { UsingSalesTax: false, PartnerTaxEnabled: true } },
      { preferences: { UsingSalesTax: true, PartnerTaxEnabled: "false" } },
      { defaultTaxCode: null },
      { defaultTaxCode: { value: "TAX" } },
      { defaultTaxCode: { value: "55", name: "Other district" } },
      { defaultTaxCode: { value: "56" } },
      { group: null },
      { group: { ...group, Id: "56" } },
      { group: { ...group, Active: false } },
      { group: { ...group, Taxable: false } },
      { group: { ...group, TaxGroup: false } },
      { group: { ...group, Name: "" } },
    ]
  ) {
    const app = taxableFeeFixture();
    Object.assign(app.controls, changes);
    const result = await app.send("paperwork_review", {
      DefaultTaxCodeRef: { value: group.Id },
      salesTax: group,
      taxCents: 825,
    });
    assertEquals(result.status, 409);
    assertMatch(result.body.error, /^The bookkeeper needs to .*sales tax/);
    assertEquals(app.current.failure, result.body.error);
    assert(!app.actions.includes("claim"));
    assertEquals(app.posts, []);
  }
});

Deno.test("sales tax readiness checks the linked payer and verified items without saving a paper", async () => {
  const app = taxableFeeFixture();
  const readiness = async () =>
    (await app.send("paperwork_readiness", { teamId: id })).body.readiness;
  const manual = await readiness();
  assertEquals(manual.ready, true);
  assertEquals(manual.salesTax, "QuickBooks manual tax · Verified district");
  assertEquals(manual.taxIssue, null);
  app.controls.defaultTaxCode = null;
  const invalid = await readiness();
  assertEquals(invalid.ready, false);
  assertEquals(invalid.salesTax, null);
  assertMatch(invalid.taxIssue, /default sales tax group/);
  assertEquals(invalid.issues, [invalid.taxIssue]);
  app.controls.preferences = { UsingSalesTax: true, PartnerTaxEnabled: true };
  const automatic = await readiness();
  assertEquals(automatic.salesTax, "QuickBooks automatic tax · Austin, TX");
  assertEquals(automatic.ready, true);
  assertEquals(automatic.taxIssue, null);
  assert(app.accounting.every((request) => request.startsWith("GET ")));
  assert(app.actions.every((action) => action === "readiness"));
});

Deno.test("the tax mode, group revision and shipping destination are bound to confirmation", async () => {
  const app = setup();
  app.controls.customerTaxable = true;
  app.controls.preferences = { UsingSalesTax: true, PartnerTaxEnabled: false };
  const manual = await app.review();
  app.controls.group = { ...group, SyncToken: "3" };
  assertEquals((await app.send("paperwork_export", manual)).status, 409);
  app.controls.preferences = { UsingSalesTax: true, PartnerTaxEnabled: true };
  assertEquals((await app.send("paperwork_export", manual)).status, 409);
  const automatic = await app.review();
  app.controls.shipping = { ...destination, Line2: "Unit C" };
  assertEquals((await app.send("paperwork_export", automatic)).status, 409);
  assert(!app.actions.includes("claim"));
  assertEquals(app.posts, []);
});

Deno.test("automatic sales tax requires a complete US shipping address even with a billing address and manual code", async () => {
  for (
    const shipping of [
      null,
      { ...destination, Line1: "" },
      { ...destination, City: "" },
      { ...destination, CountrySubDivisionCode: "" },
      { ...destination, PostalCode: "???" },
      { ...destination, Country: "CA" },
    ]
  ) {
    const app = taxableFeeFixture();
    app.controls.preferences = { UsingSalesTax: true, PartnerTaxEnabled: true };
    app.controls.shipping = shipping;
    const result = await app.send("paperwork_review", { ShipAddr: destination });
    assertEquals(result.status, 409);
    assertMatch(result.body.error, /^The bookkeeper needs to .*shipping address/);
    assert(!app.accounting.some((request) => request.includes("/taxcode/")));
    assert(!app.actions.includes("claim"));
    assertEquals(app.posts, []);
  }
});

Deno.test("automatic tax sends only the verified shipping address and holds a changed destination", async () => {
  for (const wrongAddress of [false, true]) {
    const app = taxableFeeFixture();
    app.controls.preferences = { UsingSalesTax: true, PartnerTaxEnabled: true };
    app.controls.wrongAddress = wrongAddress;
    app.controls.defaultTaxCode = null;
    const review = (await app.send("paperwork_review")).body.review;
    assertEquals(review.taxStatus, "QuickBooks automatic tax · Austin, TX");
    const result = await app.send("paperwork_export", {
      fingerprint: review.fingerprint,
      ShipAddr: { ...destination, City: "Dallas" },
      TxnTaxDetail: { TotalTax: 99 },
    });
    assertEquals(app.posts[0].ShipAddr, destination);
    assert(!("TxnTaxDetail" in app.posts[0]));
    assert(!app.accounting.some((request) => request.includes("/taxcode/")));
    const saved = result.body.slip;
    if (wrongAddress) {
      assertEquals(saved.state, "check");
      assertMatch(saved.failure, /shipping address/);
      assert(!app.actions.includes("finish"));
    } else {
      assertEquals(saved.state, "posted");
      assertEquals(saved.invoice.taxCents, 825);
      assertEquals(saved.invoice.totalCents, 18025);
    }
  }
});

Deno.test("wrong or missing group and zero tax stay open for checking with no duplicate charge", async () => {
  for (const returnedCode of ["wrong", "missing", "match"] as const) {
    const app = taxableFeeFixture();
    app.controls.returnedCode = returnedCode;
    if (returnedCode === "match") app.controls.simulatedTaxRateBps = 0;
    const review = (await app.send("paperwork_review")).body.review;
    const confirmation = { fingerprint: review.fingerprint };
    const result = await app.send("paperwork_export", confirmation);
    assertEquals(result.body.slip.state, "check");
    assertMatch(
      result.body.slip.failure,
      returnedCode === "match" ? /no sales tax/ : /sales tax group/,
    );
    const before = app.accounting.length;
    assertEquals((await app.send("paperwork_check")).body.slip.state, "check");
    assertEquals((await app.send("paperwork_export", confirmation)).body.slip.state, "check");
    assertEquals(app.accounting.slice(before), ["GET /v3/company/991/query"]);
    assert(!app.actions.includes("finish"));
    assertEquals(app.posts.length, 1);
  }
});

Deno.test("existing claims without a tax snapshot recover by GET only and hold unexplained zero tax", async () => {
  for (const positive of [true, false]) {
    const app = taxableFeeFixture();
    app.controls.legacyClaim = true;
    app.controls.returnedCode = "missing";
    app.controls.mode = "drop";
    if (!positive) app.controls.simulatedTaxRateBps = 0;
    const review = (await app.send("paperwork_review")).body.review;
    const lost = await app.send("paperwork_export", { fingerprint: review.fingerprint });
    assertEquals(lost.body.slip.state, "check");
    app.controls.preferences = null;
    const before = app.accounting.length;
    const saved = (await app.send("paperwork_check")).body.slip;
    assertEquals(saved.state, positive ? "posted" : "check");
    if (positive) assertEquals(saved.invoice.taxCents, 825);
    assertEquals(app.accounting.slice(before), ["GET /v3/company/991/query"]);
    assertEquals(app.posts.length, 1);
  }
});

Deno.test("non-taxable items need no company sales tax lookup even for taxable customers", async () => {
  const app = setup();
  app.controls.preferences = null;
  app.controls.customerTaxable = true;
  app.controls.taxableCategory = "None";
  const result = await app.send("paperwork_export", await app.review());
  assertEquals(result.body.slip.invoice.taxCents, 0);
  assertEquals(result.body.slip.invoice.totalCents, 9515);
  assert(!app.accounting.some((request) => request.endsWith("/preferences")));
  assert(!("TxnTaxDetail" in app.posts[0]) && !("ShipAddr" in app.posts[0]));
});

Deno.test("a zero-tax $15 fee is held until the original unsent invoice confirms $1.20 tax", async () => {
  const app = taxableFeeFixture();
  app.current.paper.lines[1].priceCents = 1500;
  app.current.totalCents = 8700;
  app.controls.simulatedTaxRateBps = 0;
  const review = (await app.send("paperwork_review")).body.review;
  assertEquals(review.subtotalCents, 8700);
  const held = (await app.send("paperwork_export", { fingerprint: review.fingerprint })).body.slip;
  assertEquals(held.state, "check");
  assertMatch(held.failure, /no sales tax/);
  assert(!app.actions.includes("finish"));
  const before = app.accounting.length;
  // Simulate a bookkeeper correcting the original in QuickBooks, outside this app.
  app.controls.correctedTaxCents = 120;
  const confirmed = (await app.send("paperwork_check")).body.slip;
  assertEquals(confirmed.state, "posted");
  assertEquals(confirmed.invoice.number, app.posts[0].DocNumber);
  assertEquals(confirmed.invoice.taxCents, 120);
  assertEquals(confirmed.invoice.totalCents, 8820);
  assertEquals(app.accounting.slice(before), ["GET /v3/company/991/query"]);
  assertEquals(app.posts.length, 1);
  assertEquals(app.actions.filter((a) => a === "claim" || a === "finish"), ["claim", "finish"]);
});
