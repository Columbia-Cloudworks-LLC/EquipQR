import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import { readBoundedBody } from "../_shared/bounded-body.ts";
import { webhookSchema, buildInvoiceStatusEventRows as rows } from "./index.ts";

Deno.test("webhook sizes use bytes and invalid entities are rejected", async () => {
  const req = new Request("https://example.invalid", { method: "POST", body: "éé" });
  await assertRejects(() => readBoundedBody(req, 3), RangeError);
  assertEquals(webhookSchema.safeParse({ eventNotifications: [{ realmId: 3 }] }).success, false);
});

Deno.test("a delivery key is stable across retries and scoped separately to both tenants", () => {
  const entity = { id: "1", name: "Invoice", operation: "Update" };
  const payload = webhookSchema.parse({ eventNotifications: [
    { realmId: "1", dataChangeEvent: { entities: [entity, entity] } },
  ] });
  const bindings = ["a", "b"].map(organization_id => ({ organization_id, realm_id: "1" }));
  const all = [...rows(payload, bindings, "d"), ...rows(payload, bindings, "d")];
  assertEquals(new Set(all.map(r => [r.organization_id, r.realm_id, r.delivery_key].join(":"))).size, 2);
  assertEquals(rows(payload, bindings, "next")[0].delivery_key !== all[0].delivery_key, true);
});
