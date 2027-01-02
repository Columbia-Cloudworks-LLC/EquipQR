import { assertEquals } from "jsr:@std/assert@1";
import { notifyPrivacyOwner, resolveShop } from "./routing.ts";

const id = "11111111-2222-4333-8444-555555555555";
const production = "https://equipqr.app";

Deno.test("public intake never infers a shop and enforces explicit active membership", async () => {
  const member = (user: string, shop: string) => Promise.resolve(user === "member" && shop === id);
  assertEquals(await resolveShop(undefined, null, member), null);
  assertEquals(await resolveShop(null, "member", member), null);
  assertEquals(await resolveShop(id, null, member), false);
  assertEquals(await resolveShop(id, "other", member), false);
  assertEquals(await resolveShop([], "member", member), false);
  assertEquals(await resolveShop("malformed", "member", member), false);
  assertEquals(await resolveShop(id, "member", member), id);
});

Deno.test("alerts only the fixed production inbox and deduplicates by receipt", async () => {
  const sent: string[] = [];
  const result = await notifyPrivacyOwner(id, production, "stub", (message) => {
    sent.push(...message.to);
    assertEquals(message.idempotencyKey, "privacy-intake-" + id);
    assertEquals(message.html.includes(id), true);
    return Promise.resolve({ data: { id: "message" }, error: null });
  });
  assertEquals(result, "accepted");
  assertEquals(sent, ["privacy@equipqr.app"]);
});

Deno.test("preview does not deliver mail and provider failure leaves the receipt intact", async () => {
  let calls = 0;
  const fail = () => { calls++; return Promise.reject(new Error("offline")); };
  assertEquals(await notifyPrivacyOwner(id, "https://preview.equipqr.app", "stub", fail), "skipped");
  assertEquals(await notifyPrivacyOwner(id, production, null, fail), "failed");
  assertEquals(await notifyPrivacyOwner(id, production, "stub", fail), "failed");
  assertEquals(calls, 1);
});
