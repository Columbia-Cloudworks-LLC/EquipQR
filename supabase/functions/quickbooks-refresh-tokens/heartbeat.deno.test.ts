import { assertEquals } from "jsr:@std/assert@1";
import { createClient } from "npm:@supabase/supabase-js@2.45.0";
import { handleTokenRefresh } from "./index.ts";

const secret = "BETTER_STACK_QUICKBOOKS_HEARTBEAT_URL";
const testUrl = "https://incidents.betterstack.com/api/v1/heartbeat/refresh_test_only";
const connection = { id: "test", organization_id: "test-org", realm_id: "test-realm" };

Deno.test("QuickBooks pings on idle and complete refreshes and skips HTTP 200 partial failures", async () => {
  const savedFetch = globalThis.fetch;
  const original = Deno.env.get(secret);
  const pings: string[] = [];
  let attempted = 0;
  let failSecond = false;
  let rows: typeof connection[] = [];
  let scanError = false;
  try {
    Deno.env.set(secret, testUrl);
    globalThis.fetch = (input) => {
      pings.push(String(input));
      return Promise.resolve(new Response(null, { status: 204 }));
    };
    const secrets = {
      supabaseUrl: "https://db.example.invalid",
      supabaseServiceKey: "service-test-only",
      clientId: "fixture",
      clientSecret: "fixture",
    };
    const supabaseClient = createClient(secrets.supabaseUrl, secrets.supabaseServiceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: {
        fetch: (input) => {
          const path = new URL(String(input)).pathname;
          if (path.endsWith("/quickbooks_connection_reviews")) return Promise.resolve(Response.json([]));
          if (path.endsWith("/quickbooks_credentials")) {
            return Promise.resolve(
              scanError ? Response.json({ message: "unavailable" }, { status: 400 }) : Response.json(rows),
            );
          }
          if (path.endsWith("/checkout_quickbooks_pair")) {
            attempted++;
            // A concurrent refresh already persisted a new access token.
            const busy = failSecond && attempted === 2;
            return Promise.resolve(
              Response.json(busy ? { state: "busy" } : { state: "ready", access: "fixture" }),
            );
          }
          throw new Error("Unexpected request");
        },
      },
    });
    const invoke = (authorized = true) =>
      handleTokenRefresh({
        req: new Request("https://worker.example.invalid", {
          method: "POST",
          headers: authorized ? { Authorization: "Bearer " + secrets.supabaseServiceKey } : {},
        }),
        ctx: { correlationId: "test-only" },
        corsHeaders: {},
        secrets,
        supabaseClient,
      });

    assertEquals((await invoke(false)).status, 401);
    scanError = true;
    assertEquals((await invoke()).status, 500);
    assertEquals(pings.length, 0);

    scanError = false;
    assertEquals((await (await invoke()).json()).refreshed, 0);
    assertEquals(pings, [testUrl]);

    rows = [connection, { ...connection, id: "second" }];
    failSecond = true;
    const partial = await invoke();
    assertEquals(partial.status, 200);
    assertEquals((await partial.json()).failed, 1);
    assertEquals(pings, [testUrl]);

    failSecond = false;
    assertEquals((await (await invoke()).json()).refreshed, 2);
    assertEquals(pings, [testUrl, testUrl]);
  } finally {
    globalThis.fetch = savedFetch;
    if (original === undefined) Deno.env.delete(secret);
    else Deno.env.set(secret, original);
  }
});
