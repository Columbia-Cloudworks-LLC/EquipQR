import { assertEquals } from "jsr:@std/assert@1";
import { schedulerClaim } from "./scheduler.ts";

const challenge = "ffff5555-0000-4000-8000-000000000011";

// Stand-ins for claims already verified by the Supabase gateway.
function request(role: string, value: unknown, exp = Math.floor(Date.now() / 1000) + 300) {
  const payload = btoa(JSON.stringify({ role, exp }));
  return new Request("https://example.test/", {
    method: "POST",
    headers: { Authorization: "Bearer header." + payload + ".signature" },
    body: JSON.stringify({ challenge: value, action: "due", org: "ignore", serviceRole: true }),
  });
}

Deno.test("the verified role selects the inbox challenge type and the body cannot select a tenant", async () => {
  assertEquals(await schedulerClaim(request("anon", challenge), false), { action: "due_gateway", challenge });
  assertEquals(await schedulerClaim(request("service_role", challenge), true), { action: "due", challenge });
  assertEquals(await schedulerClaim(request("authenticated", challenge), false), null);
  assertEquals(await schedulerClaim(request("anon", challenge, 1), false), null);
});

Deno.test("both private inbox paths require a single UUID challenge", async () => {
  for (const value of [undefined, null, "", "invalid", [challenge], { challenge }]) {
    assertEquals(await schedulerClaim(request("anon", value), false), null);
    assertEquals(await schedulerClaim(request("service_role", value), true), null);
  }
});
