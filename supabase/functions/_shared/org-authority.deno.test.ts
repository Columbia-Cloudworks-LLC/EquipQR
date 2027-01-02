import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import { createClient } from "npm:@supabase/supabase-js@2.45.0";
import { adminOperations, authorizeOrgOperation } from "./org-authority.ts";

const supabase = createClient("http://localhost:54321", "synthetic", {
  auth: { persistSession: false, autoRefreshToken: false },
});
const caller = {
  supabase, user: { id: "actor", aud: "authenticated", app_metadata: {}, user_metadata: {}, created_at: "" },
};
const org = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

for (const operation of adminOperations) {
  Deno.test(operation + " denies invalid, revoked and failed lookups before service access", async () => {
    let clients = 0;
    const create = () => { clients++; return supabase; };
    assertEquals(await authorizeOrgOperation(caller, "", operation, () => Promise.resolve(true), create), null);
    assertEquals(await authorizeOrgOperation(caller, org, operation, () => Promise.resolve(false), create), null);
    await assertRejects(() => authorizeOrgOperation(caller, org, operation, () => Promise.reject(new Error("offline")), create));
    assertEquals(clients, 0);
    const allowed = await authorizeOrgOperation(caller, org, operation, (client, actor, id) =>
      Promise.resolve(client === supabase && actor === "actor" && id === org), create);
    assertEquals(allowed?.organizationId, org);
    assertEquals(clients, 1);
  });
}
