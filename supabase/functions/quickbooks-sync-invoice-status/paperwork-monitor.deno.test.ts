import { assert, assertEquals } from "jsr:@std/assert@1";
import { createClient } from "npm:@supabase/supabase-js@2.45.0";
import { beginPaperworkMonitor, consumeSchedulerNonce } from "./paperwork-monitor.ts";
import { QBO_ENVIRONMENT } from "../_shared/quickbooks-config.ts";
import {
  expectedInvoice,
  invoicePayload,
  readPaper,
} from "../quickbooks-export-invoice/qbo-paperwork-lines.ts";

const org = "11000000-0000-4000-8000-000000000011";
const actor = "21000000-0000-4000-8000-000000000021";
const id = "31000000-0000-4000-8000-000000000031";
const clientFor = (fetch: typeof globalThis.fetch) =>
  createClient("http://127.0.0.1:51434", "fixture", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch },
  });

// Test-only stand-ins for claims already authenticated by the Edge gateway.
function gatewayToken(role: string, exp = Math.floor(Date.now() / 1000) + 300) {
  return "header." + btoa(JSON.stringify({ role, exp })).replace(/=+$/, "") + ".signature";
}

Deno.test("scheduled sync accepts an independently issued anonymous bearer with one valid DB nonce", async () => {
  const anon = gatewayToken("anon");
  const rejected: string[] = [];
  const attempts: string[] = [];
  let available = true;
  const client = clientFor(async (input, init) => {
    const req = new Request(input, init);
    const { p_action, p_data } = await req.json();
    assertEquals(new URL(req.url).pathname, "/rest/v1/rpc/paperwork_monitor");
    assertEquals(p_action, "consume");
    attempts.push(p_data.nonce);
    if (!available) return Response.json(false);
    available = false;
    return Response.json(true);
  });
  const call = (token: string, nonce: string, method = "POST") =>
    consumeSchedulerNonce(
      new Request("http://127.0.0.1:51434/sync", {
        method,
        headers: {
          authorization: "Bearer " + token,
          "x-paperwork-nonce": nonce,
        },
      }),
      client,
      (reason) => rejected.push(reason),
    );
  assertEquals(await call(anon, ""), false);
  assertEquals(await call("wrong", id), false);
  assertEquals(await call(anon, "invalid"), false);
  assertEquals(await call(anon, id, "GET"), false);
  assertEquals(await call(gatewayToken("authenticated"), id), false);
  assertEquals(await call(gatewayToken("anon", 1), id), false);
  assertEquals(await call(gatewayToken("service_role"), id), false);
  assertEquals(attempts, []);
  assertEquals(await call(anon, id), true);
  assertEquals(await call(anon, id), false);
  assertEquals(attempts, [id, id]);
  assertEquals(rejected.at(-1), "expired-or-used-challenge");
  const failure = clientFor(() =>
    Promise.resolve(Response.json({ message: "denied" }, { status: 403 }))
  );
  assertEquals(
    await consumeSchedulerNonce(
      new Request("http://127.0.0.1:51434/sync", {
        method: "POST",
        headers: { authorization: "Bearer " + anon, "x-paperwork-nonce": id },
      }),
      failure,
      (reason) => rejected.push(reason),
    ),
    false,
  );
  assertEquals(rejected.at(-1), "challenge-store-unavailable");
  assert(rejected.includes("missing-challenge"));
  assert(rejected.includes("invalid-challenge"));
  assert(!JSON.stringify(rejected).includes(id));
});

Deno.test("monitor distinguishes a completed idle run, verified reads and a failed tenant", async () => {
  const events: Record<string, unknown>[] = [];
  const supabaseClient = clientFor(async (input, init) => {
    const { p_action, p_data } = await new Request(input, init).json();
    if (p_action === "organizations") return Response.json(["idle", "verified", "failed"]);
    if (p_action === "due") return Response.json([]);
    events.push({ action: p_action, ...p_data });
    return Response.json(true);
  });
  const progress = await beginPaperworkMonitor({
    supabaseClient,
    secrets: { clientId: "x", clientSecret: "x" },
  });
  assertEquals(await progress.recover(), { recovered: 0, unresolved: 0 });
  progress.read("verified");
  progress.read("verified");
  progress.failed("failed", "Needs a check.");
  await progress.finish();
  assertEquals(
    events.filter((e) => e.action === "success").sort((a, b) =>
      String(a.org).localeCompare(String(b.org))
    ),
    [
      { action: "success", org: "idle", reads: 0 },
      { action: "success", org: "verified", reads: 2 },
    ],
  );
  assert(
    events.some((e) =>
      e.action === "attempt" && e.org === "failed" && e.issue === "Needs a check."
    ),
  );
});

Deno.test("scheduled recovery verifies the original authorized claim by GET without retrying stock or billing", () =>
  verifyScheduledRecovery(true));

Deno.test("a stale recovery acknowledgement leaves the invoice unconfirmed and finishes the scan", () =>
  verifyScheduledRecovery(false));

async function verifyScheduledRecovery(acknowledged: boolean) {
  const paper = readPaper({
    paper: {
      reference: "A",
      serviceDate: "2026-12-22",
      invoiceDate: "2026-12-26",
      dueDate: "2027-01-26",
      disposition: "invoice",
      holds: [],
      lines: [
        {
          id: "line",
          kind: "labor",
          quantity: 45,
          unit: "min",
          description: "Service",
          usage: "none",
          priceSource: "shop",
          priceCents: 9600,
        },
      ],
    },
  });
  const expected = expectedInvoice(
    paper,
    id,
    "101",
    false,
    new Map([[paper.lines[0].item, { id: "11", taxable: false }]]),
  );
  const fingerprint = "a".repeat(64);
  const payload = invoicePayload(expected, fingerprint);
  const document = {
    ...payload,
    Id: "408",
    TotalAmt: 72,
    Balance: 72,
    Line: [{ ...payload.Line[0], Id: "1" }],
  };
  const actions: string[] = [];
  const results: Record<string, unknown>[] = [];
  const supabaseClient = clientFor(async (input, init) => {
    const req = new Request(input, init);
    const route = new URL(req.url).pathname;
    if (route.endsWith("/quickbooks_credentials")) {
      return Response.json({ id: "cred", organization_id: org, realm_id: "991" });
    }
    if (route.endsWith("/checkout_quickbooks_pair")) {
      return Response.json({ state: "ready", access: "fixture" });
    }
    const { p_action, p_data, p_actor } = await req.json();
    if (route.endsWith("/paperwork_monitor")) {
      if (p_action === "organizations") return Response.json([org]);
      if (p_action === "due") return Response.json([{ org, actor, id }]);
      results.push({ action: p_action, ...p_data });
      return Response.json(p_action !== "checked" || acknowledged);
    }
    assertEquals(p_actor, actor);
    actions.push(p_action);
    if (p_action === "status") {
      return Response.json({
        slip: { id, state: "check" },
        claim: {
          fingerprint,
          expected,
          environment: QBO_ENVIRONMENT,
          realmId: "991",
          customerId: "101",
        },
      });
    }
    assertEquals(p_action, "finish");
    assertEquals(p_data.receipt.totalCents, 7200);
    return Response.json({ slip: { id, state: "posted" } });
  });
  const original = globalThis.fetch;
  const methods: string[] = [];
  try {
    globalThis.fetch = (input, init) => {
      const request = new Request(input, init);
      methods.push(request.method);
      assert(new URL(request.url).searchParams.get("query")?.includes(expected.number));
      return Promise.resolve(Response.json({ QueryResponse: { Invoice: [document] } }));
    };
    const progress = await beginPaperworkMonitor({
      supabaseClient,
      secrets: { clientId: "x", clientSecret: "x" },
    });
    assertEquals(
      await progress.recover(),
      acknowledged ? { recovered: 1, unresolved: 0 } : { recovered: 0, unresolved: 1 },
    );
    await progress.finish();
    assertEquals(actions, ["status", "finish"]);
    assertEquals(methods, ["GET"]);
    assert(results.some((e) => e.action === "checked" && e.result === "posted"));
    assertEquals(results.some((e) => e.action === "success" && e.reads === 1), acknowledged);
    assertEquals(results.some((e) => e.action === "attempt" && !!e.issue), !acknowledged);
  } finally {
    globalThis.fetch = original;
  }
}
