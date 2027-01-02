import { assertEquals, assertRejects, assertThrows } from "jsr:@std/assert@1";
import { getCompanyName, revokeAtIntuit } from "./quickbooks-connection.ts";
import { resolveQboApiBase, QBO_API_BASE_SANDBOX, QBO_API_BASE_PRODUCTION } from "./quickbooks-config.ts";
import { invitationSite } from "./invitation-sender.ts";

Deno.test("stable preview uses the sandbox even without a flag and rejects a live override", () => {
  const names = ["QBO_API_BASE", "QBO_USE_SANDBOX", "PUBLIC_SITE_URL"];
  const saved = names.map((name) => Deno.env.get(name));
  try {
    names.forEach((name) => Deno.env.delete(name));
    Deno.env.set("PUBLIC_SITE_URL", "https://preview.equipqr.app/");
    assertEquals(resolveQboApiBase(), QBO_API_BASE_SANDBOX);
    Deno.env.set("QBO_API_BASE", QBO_API_BASE_PRODUCTION);
    assertThrows(() => resolveQboApiBase());
  } finally {
    names.forEach((name, i) => {
      const old = saved[i];
      if (old === undefined) Deno.env.delete(name);
      else Deno.env.set(name, old);
    });
  }
});

Deno.test("preview sender and invitation links agree even with stale site config", () => {
  const preview = { from: "EquipQR <invite@preview.equipqr.app>", origin: "https://preview.equipqr.app" };
  assertEquals(invitationSite(preview.origin + "/", "https://local.invalid"), preview);
  assertEquals(invitationSite("https://equipqr.app", "https://uzvtxxvgjzstndbyrwxg.supabase.co/"), preview);
  assertEquals(invitationSite("https://equipqr.app", "https://other.invalid").from, "EquipQR <invite@equipqr.app>");
  assertThrows(() => invitationSite("https://other.invalid", "https://local.invalid"));
});

Deno.test("read the authorized CompanyInfo and reject missing names and failed requests", async () => {
  const saved = globalThis.fetch;
  try {
    globalThis.fetch = (input, init) => {
      const url = new URL(String(input));
      assertEquals(url.pathname, "/v3/company/123/companyinfo/123");
      assertEquals(new Headers(init?.headers).get("Authorization"), "Bearer fixture");
      return Promise.resolve(Response.json({ CompanyInfo: { CompanyName: " Acme " } }));
    };
    assertEquals(await getCompanyName("123", "fixture"), "Acme");
    globalThis.fetch = () => Promise.resolve(Response.json({ CompanyInfo: {} }));
    await assertRejects(() => getCompanyName("123", "fixture"));
    globalThis.fetch = () => Promise.resolve(new Response(null, { status: 403 }));
    await assertRejects(() => getCompanyName("123", "fixture"));
  } finally {
    globalThis.fetch = saved;
  }
});

Deno.test("revoke confirms only an Intuit success and fails closed on transport failure", async () => {
  const saved = globalThis.fetch;
  const client = { clientId: "client", clientSecret: "mock" };
  try {
    globalThis.fetch = (input, init) => {
      assertEquals(String(input), "https://developer.api.intuit.com/v2/oauth2/tokens/revoke");
      assertEquals(init?.method, "POST");
      assertEquals(new Headers(init?.headers).get("Authorization"), "Basic " + btoa("client:mock"));
      assertEquals(init?.body, JSON.stringify({ token: "sample" }));
      return Promise.resolve(new Response(null, { status: 200 }));
    };
    assertEquals(await revokeAtIntuit(client, "sample"), true);
    globalThis.fetch = () => Promise.resolve(new Response(null, { status: 503 }));
    assertEquals(await revokeAtIntuit(client, "sample"), false);
    globalThis.fetch = () => Promise.reject(new Error("offline"));
    assertEquals(await revokeAtIntuit(client, "sample"), false);
  } finally {
    globalThis.fetch = saved;
  }
});
