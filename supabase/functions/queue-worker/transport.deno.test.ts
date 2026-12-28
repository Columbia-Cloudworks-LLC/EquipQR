// #1702. Exercise the installed client and both receiver contracts offline.
// These fixtures are deliberately not usable project credentials.
import { assertEquals } from "jsr:@std/assert@1";
import { authorizeServiceRoleRequest } from "../_shared/service-role-auth.ts";
import { validateServiceRoleAuth } from "../process-export-job/index.ts";
import { buildSupabaseDrainClient } from "./index.ts";

const credential = "local-worker-fixture";
const base = "https://local-only.invalid";

Deno.test("worker SDK supplies the current service identity to both receivers and queue RPCs", async () => {
  const requests: Request[] = [];
  const client = buildSupabaseDrainClient(base, credential, (input, init) => {
    const request = new Request(input, init);
    requests.push(request);
    const path = new URL(request.url).pathname;
    if (path.endsWith("/read")) return Promise.resolve(Response.json([]));
    if (path.endsWith("/archive_expired_queue_message")) return Promise.resolve(Response.json("archived"));
    if (path.startsWith("/rest/")) return Promise.resolve(Response.json(true));
    return Promise.resolve(Response.json({ success: true }));
  });

  assertEquals((await client.read("notifications", 10, 60)).data, []);
  assertEquals((await client.invoke("notifications", {})).error, null);
  assertEquals((await client.invoke("exports", {})).error, null);
  assertEquals(await client.expireMessage("exports", 23, 2), "archived");
  assertEquals((await client.archiveMessage("notifications", 31)).error, null);
  assertEquals((await client.deleteMessage("exports", 42)).error, null);
  assertEquals(requests.map((request) => new URL(request.url).pathname), [
    "/rest/v1/rpc/read",
    "/functions/v1/send-push-notification",
    "/functions/v1/process-export-job",
    "/rest/v1/rpc/archive_expired_queue_message",
    "/rest/v1/rpc/archive",
    "/rest/v1/rpc/delete",
  ]);
  for (const req of requests) {
    assertEquals(req.method, "POST");
    assertEquals(req.headers.get("apikey"), credential);
    assertEquals(req.headers.get("authorization"), "Bearer " + credential);
  }
  assertEquals(requests[0].headers.get("content-profile"), "pgmq_public");
  assertEquals(authorizeServiceRoleRequest(requests[1], credential).ok, true);
  assertEquals(validateServiceRoleAuth(requests[2], credential), true);
  assertEquals(await requests[3].json(), { p_queue_name: "exports", p_msg_id: 23, p_read_ct: 2 });
});

Deno.test("an API key alone cannot replace a service bearer in the existing handlers", () => {
  const cases: HeadersInit[] = [
    {},
    { apikey: credential },
    { Authorization: "Bearer wrong-fixture" },
    { Authorization: "Bearer user-session", apikey: credential },
  ];
  for (const headers of cases) {
    const request = new Request(base, { method: "POST", headers });
    assertEquals(validateServiceRoleAuth(request, credential), false);
    assertEquals(authorizeServiceRoleRequest(request, credential).ok, false);
  }
});

Deno.test("missing archive or delete acknowledgements cannot count as successful delivery", async () => {
  const client = buildSupabaseDrainClient(base, credential, () => Promise.resolve(Response.json(false)));
  assertEquals(await client.expireMessage("exports", 1, 1), "failed");
  assertEquals(Boolean((await client.deleteMessage("notifications", 1)).error), true);
  assertEquals(Boolean((await client.archiveMessage("notifications", 1)).error), true);
});

Deno.test("a 200 without a job acknowledgement is retryable on both queues", async () => {
  for (const body of [null, {}, { success: "true" }]) {
    const client = buildSupabaseDrainClient(base, credential, () => Promise.resolve(Response.json(body)));
    for (const queue of ["notifications", "exports"]) {
      const result = await client.invoke(queue, {});
      assertEquals(result.error?.message, "Missing job acknowledgement");
      assertEquals(result.permanentFailure, undefined);
    }
  }
});
