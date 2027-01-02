import { assert, assertEquals } from "jsr:@std/assert@1";
import { __syncTestables } from "./index.ts";

const key = "BETTER_STACK_INVOICE_SYNC_HEARTBEAT_URL";
const destination = "https://incidents.betterstack.com/api/v1/heartbeat/invoice_test_only";
const org = "11000000-0000-4000-8000-000000000011";
const event = {
  id: "event", organization_id: org, realm_id: "realm", entity_name: "Invoice",
  entity_id: "invoice", operation: "Delete", attempts: 1,
};

Deno.test("invoice heartbeat requires complete scans and confirmed writes on both scheduler paths", async () => {
  const env = {
    SUPABASE_URL: "https://db.example.invalid",
    SUPABASE_SERVICE_ROLE_KEY: "fixture-service",
    INTUIT_CLIENT_ID: "fixture-client",
    INTUIT_CLIENT_SECRET: "fixture-secret",
    [key]: destination,
    BETTER_STACK_QUICKBOOKS_HEARTBEAT_URL: "https://incidents.betterstack.com/api/v1/heartbeat/refresh_test_only",
  };
  const saved = Object.keys(env).map((name) => [name, Deno.env.get(name)] as const);
  const originalFetch = globalThis.fetch;
  const unexpected: string[] = [];
  const steps: string[] = [];
  let scenario = "";
  let pings = 0;
  let exact = false;
  try {
    for (const [name, value] of Object.entries(env)) Deno.env.set(name, value);
    globalThis.fetch = async (input, init) => {
      const req = new Request(input, init);
      const url = new URL(req.url);
      if (req.url === destination) {
        pings++;
        steps.push("ping");
        if (scenario === "offline") throw new TypeError("unavailable");
        return new Response(null, { status: 204 });
      }
      const route = url.pathname.split("/").at(-1);
      if (url.origin === env.SUPABASE_URL) {
        switch (route) {
          case "mutation_receipts":
            if (scenario === "missing mirrors") return Response.json(null);
            return Response.json(scenario === "mirror" ? [{ scope_id: org, actor_id: "job", request_key: "k" }] : []);
          case "finish_invoice_mirror":
            return Response.json({ message: "unavailable" }, { status: 400 });
          case "paperwork_monitor": {
            const { p_action } = await req.json();
            steps.push(p_action);
            if (p_action === "consume") return Response.json(scenario !== "replay");
            if (p_action === "organizations") return Response.json([org]);
            if (p_action === "due") return Response.json(scenario === "unconfirmed" ? [{ org }] : []);
            if (p_action === "success" && scenario === "completion") return Response.json(false);
            return Response.json(true);
          }
          case "claim_quickbooks_invoice_status_events":
            if (scenario === "missing events") return Response.json(null);
            if (scenario === "event") return Response.json([{ ...event, operation: "Update" }]);
            return Response.json(["delete", "lost claim"].includes(scenario) ? [event] : []);
          case "quickbooks_credentials":
            return Response.json([]);
          case "reflect_invoice":
            return Response.json(1);
          case "quickbooks_invoice_status_events":
            exact = req.headers.get("prefer")?.includes("count=exact") === true;
            return new Response(null, {
              status: 204,
              headers: { "Content-Range": scenario === "lost claim" ? "*/0" : "0-0/1" },
            });
          case "work_orders":
            if (scenario === "missing invoices") return Response.json(null);
            if (req.method === "PATCH") return new Response(null, { status: 204 });
            return Response.json(scenario === "invoice"
              ? [{ id: "order", organization_id: org, quickbooks_realm_id: "realm", quickbooks_invoice_id: "1" }]
              : []);
        }
      }
      unexpected.push(req.method);
      throw new Error("Unexpected destination");
    };
    async function invoke(name: string, expected: number, expectedPings = 0) {
      scenario = name;
      steps.length = 0;
      pings = 0;
      const headers = new Headers();
      if (name === "nonce" || name === "replay") {
        const claims = btoa(JSON.stringify({ role: "anon", exp: Math.floor(Date.now() / 1000) + 300 }));
        headers.set("Authorization", "Bearer header." + claims.replace(/=+$/, "") + ".signature");
        headers.set("x-paperwork-nonce", crypto.randomUUID());
      } else if (name !== "unauthorized") {
        headers.set("Authorization", "Bearer " + env.SUPABASE_SERVICE_ROLE_KEY);
      }
      const res = await __syncTestables.handleInvoiceSync(
        new Request("https://sync.example.invalid", { method: "POST", headers }),
      );
      const body = await res.json();
      assertEquals(res.status, expected, name);
      assertEquals(pings, expectedPings, name);
      assertEquals(unexpected, [], name);
      if (expectedPings) assertEquals(steps.slice(-2), ["success", "ping"], name);
      return body;
    }

    await invoke("unauthorized", 401);
    await invoke("replay", 401);
    await invoke("idle", 200, 1);
    await invoke("nonce", 200, 1);
    assertEquals((await invoke("delete", 200, 1)).events_processed, 1);
    assert(exact);
    assertEquals((await invoke("lost claim", 200)).events_failed, 1);
    assertEquals((await invoke("mirror", 200)).pending_mirrors, 1);
    assertEquals((await invoke("unconfirmed", 200)).requests_unconfirmed, 1);
    assertEquals((await invoke("event", 200)).events_failed, 1);
    assertEquals((await invoke("invoice", 200)).invoices_failed, 1);
    for (const scenario of ["missing events", "missing invoices", "missing mirrors", "completion"]) {
      await invoke(scenario, 500);
    }
    assertEquals((await invoke("offline", 200, 1)).success, true);
    Deno.env.delete(key);
    await invoke("unset", 200);
  } finally {
    globalThis.fetch = originalFetch;
    for (const [name, value] of saved) {
      if (value === undefined) Deno.env.delete(name);
      else Deno.env.set(name, value);
    }
  }
});
