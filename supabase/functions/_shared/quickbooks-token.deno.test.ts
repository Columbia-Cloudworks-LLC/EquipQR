import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import { createClient } from "npm:@supabase/supabase-js@2.45.0";
import { refreshQuickBooksAccessTokenIfNeeded as refresh } from "./quickbooks-token.ts";

Deno.test("scheduled and interactive refresh share a single claim and require durable success", async () => {
  for (const durable of [true, false]) {
    let claimed = false, paused = false, grants = 0, saves = 0;
    const db = createClient("http://localhost:54321", "test", {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { fetch: async (url, init) => {
        const method = String(url).split("/").pop();
        const args = JSON.parse(String(init?.body));
        assertEquals([args.p_org, args.p_realm], ["test-org", "test-realm"]);
        if (method === "checkout_quickbooks_pair") {
          if (claimed) return Response.json({ state: "busy" });
          claimed = true;
          return Response.json({ state: "refresh", claim: "claimed", refresh: "earlier" });
        }
        assertEquals(args.p_claim, "claimed");
        if (method === "save_quickbooks_pair") {
          saves++;
          return Response.json(durable);
        }
        paused = args.p_reconnect;
        return Response.json(null);
      }},
    });
    const metadata = {
      id: "test", organization_id: "test-org", realm_id: "test-realm",
      access_token_expires_at: "", refresh_token_expires_at: "",
    };
    const prior = globalThis.fetch;
    const started = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    try {
      globalThis.fetch = async () => {
        grants++;
        started.resolve();
        await release.promise;
        return Response.json({ access_token: "current", refresh_token: "next", expires_in: 3600,
          x_refresh_token_expires_in: 86400 });
      };
      const scheduled = refresh(metadata, db, "id", "fixture", { windowMinutes: 15 });
      await Promise.race([started.promise, scheduled]);
      await assertRejects(() => refresh(metadata, db, "id", "fixture"), Error, "busy");
      release.resolve();
      if (durable) assertEquals((await scheduled).accessToken, "current");
      else await assertRejects(() => scheduled, Error, "reconnect");
      assertEquals([grants, saves, paused], [1, 1, !durable]);
    } finally {
      release.resolve();
      globalThis.fetch = prior;
    }
  }
});
