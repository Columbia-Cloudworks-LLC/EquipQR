import { assert, assertEquals } from "jsr:@std/assert@1";
import { handle } from "./index.ts";

const endpoint = "https://example.test/functions/v1/private-document-drive";
const origin = "https://preview.equipqr.app";

Deno.test("Drive folder import accepts the browser preflight before authenticating the POST", async () => {
  const requested = ["apikey", "authorization", "content-type", "x-client-info"];
  const response = await handle(new Request(endpoint, {
    method: "OPTIONS",
    headers: {
      origin,
      "Access-Control-Request-Method": "POST",
      "Access-Control-Request-Headers": requested.join(", "),
    },
  }));

  assertEquals(response.status, 200);
  assertEquals(response.headers.get("Access-Control-Allow-Origin"), origin);
  assert(response.headers.get("Access-Control-Allow-Methods")?.split(/,\s*/).includes("POST"));
  const allowed = response.headers.get("Access-Control-Allow-Headers")?.toLowerCase().split(/,\s*/);
  for (const name of requested) assert(allowed?.includes(name), name);
  assertEquals(await response.text(), "");
});

Deno.test("Drive import still rejects other non-POST requests", async () => {
  const response = await handle(new Request(endpoint, { method: "GET", headers: { origin } }));
  assertEquals(response.status, 405);
  assertEquals(response.headers.get("Access-Control-Allow-Origin"), origin);
});
