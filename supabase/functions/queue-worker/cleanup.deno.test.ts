import { assertEquals } from "jsr:@std/assert@1";
import { createClient } from "npm:@supabase/supabase-js@2.45.0";
import { runScheduledFileCleanup } from "./index.ts";

const challenge = "33330000-0000-4000-8000-000000000001";

// Stand-ins for roles already checked by the Supabase JWT gateway.
function request(role: string, body: string) {
  return new Request("https://fixture.invalid", {
    method: "POST",
    headers: { Authorization: "Bearer header." + btoa(JSON.stringify({ role })) + ".signature" },
    body,
  });
}

Deno.test("cleanup requires the scheduler role and a well-formed challenge before opening the database", async () => {
  for (const req of [
    request("authenticated", JSON.stringify({ challenge })),
    request("anon", "invalid"),
    request("anon", "null"),
    request("anon", JSON.stringify({ challenge: [challenge] })),
    request("anon", JSON.stringify({ challenge: "invalid" })),
  ]) {
    assertEquals(await runScheduledFileCleanup(req, () => { throw new Error("unexpected database call"); }), false);
  }
});

Deno.test("only a successful database claim can run storage cleanup, using the queued path", async () => {
  const path = "shop/library/example.pdf";
  const calls: string[] = [];
  const bodies: unknown[] = [];
  let claim: boolean | null = null;
  const client = createClient("https://fixture.invalid", "fixture", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async (input, init) => {
      const req = new Request(input, init);
      const url = new URL(req.url);
      calls.push(req.method + " " + url.pathname);
      if (req.body) bodies.push(await req.json());
      if (url.pathname.endsWith("/rpc/consume_file_removal_challenge")) {
        if (claim === null) return Response.json({ message: "offline" }, { status: 503 });
        return Response.json(claim);
      }
      if (req.method === "GET") return Response.json([{ bucket: "equipment-manuals", path }]);
      if (url.pathname.includes("/storage/")) return Response.json([{ name: path }]);
      return new Response(null, { status: 204 });
    } },
  });
  const run = () => runScheduledFileCleanup(
    request("anon", JSON.stringify({ challenge, path: "ignored", queue: "exports" })),
    () => client,
  );
  const rpc = "POST /rest/v1/rpc/consume_file_removal_challenge";
  assertEquals(await run(), false);
  claim = false;
  assertEquals(await run(), false);
  assertEquals(calls, [rpc, rpc]);
  claim = true;
  assertEquals(await run(), true);
  assertEquals(calls, [
    rpc, rpc, rpc, "GET /rest/v1/pending_file_removals", "DELETE /storage/v1/object/equipment-manuals",
    "DELETE /rest/v1/pending_file_removals",
  ]);
  assertEquals(bodies, [
    { p_challenge: challenge }, { p_challenge: challenge }, { p_challenge: challenge }, { prefixes: [path] },
  ]);
});
