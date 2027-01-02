import { assertEquals } from "jsr:@std/assert@1";
import { handleQueueWorker } from "./index.ts";

const key = "BETTER_STACK_QUEUE_HEARTBEAT_URL";
const target = "https://incidents.betterstack.com/api/v1/heartbeat/queue_test_only";
const secrets = { supabaseUrl: "https://queue.example.invalid", serviceRoleKey: "worker-fixture" };

Deno.test("only a complete queue drain can restore a missing heartbeat", async () => {
  const savedFetch = globalThis.fetch;
  const previous = Deno.env.get(key);
  const steps: string[] = [];
  const unexpected: string[] = [];
  let failedQueue = "";
  let expired = false;
  try {
    Deno.env.set(key, target);
    globalThis.fetch = async (input, init) => {
      const req = new Request(input, init);
      const url = new URL(req.url);
      if (req.url === target) {
        steps.push("heartbeat");
        return new Response(null, { status: 204 });
      }
      if (url.origin === secrets.supabaseUrl) {
        switch (url.pathname) {
          case "/rest/v1/rpc/read": {
            const { queue_name } = await req.json();
            steps.push(queue_name);
            if (queue_name === failedQueue) return Response.json({ message: "unavailable" }, { status: 400 });
            return Response.json(expired && queue_name === "notifications"
              ? [{ msg_id: 1, read_ct: 1, enqueued_at: new Date(0).toISOString(), message: {} }]
              : []);
          }
          case "/rest/v1/rpc/archive_expired_queue_message":
            steps.push("archive");
            return Response.json("archived");
          case "/rest/v1/rpc/consume_file_removal_challenge":
            steps.push("claim");
            return Response.json(true);
          case "/rest/v1/pending_file_removals":
            steps.push("cleanup");
            return Response.json([]);
        }
      }
      unexpected.push(req.method);
      throw new Error("Unexpected delivery or destination");
    };
    const invoke = async (expected: string[], token = secrets.serviceRoleKey, status = 200) => {
      steps.length = 0;
      const req = new Request(secrets.supabaseUrl + "/functions/v1/queue-worker", {
        method: "POST",
        headers: { Authorization: "Bearer " + token },
        body: JSON.stringify({ challenge: crypto.randomUUID() }),
      });
      const response = await handleQueueWorker(req, { correlationId: "test" }, secrets);
      assertEquals(response.status, status);
      assertEquals(steps, expected);
      assertEquals(unexpected, []);
    };

    const healthy = ["exports", "notifications", "cleanup", "heartbeat"];
    await invoke(healthy);
    await invoke([], "rejected-fixture", 401);
    const anon = "header." + btoa(JSON.stringify({ role: "anon" })) + ".signature";
    await invoke(["claim", "cleanup"], anon);
    for (failedQueue of ["exports", "notifications"]) {
      await invoke(["exports", "notifications", "cleanup"]);
    }
    failedQueue = "";
    expired = true;
    await invoke(["exports", "notifications", "archive", "cleanup"]);
    expired = false;
    await invoke(healthy);
  } finally {
    globalThis.fetch = savedFetch;
    if (previous === undefined) Deno.env.delete(key);
    else Deno.env.set(key, previous);
  }
});
