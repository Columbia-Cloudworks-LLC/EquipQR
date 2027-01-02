import { assertEquals } from "jsr:@std/assert@1";
import { stub } from "jsr:@std/testing@1/mock";
import webpush from "npm:web-push@3.6.7";
import { handlePushNotification } from "./index.ts";
import { runDrainLoopForQueue, type QueueMessage } from "../queue-worker/index.ts";

const payload = {
  user_id: "00000000-0000-0000-0000-000000000001",
  title: "Work Order Assigned",
  body: "A work order has been assigned.",
  data: { notification_id: "test-notification" },
};

async function withDelivery(
  outcomes: (number | "network" | "misleading-message")[],
  verify: (call: () => Promise<Response>, deleted: string[], sent: string[]) => Promise<void>,
  options: {
    preferenceError?: boolean;
    disabled?: boolean;
    cleanupError?: boolean;
    bearer?: string;
    rejectBearer?: boolean;
  } = {},
) {
  const keys = webpush.generateVAPIDKeys();
  const env = {
    SUPABASE_URL: "http://127.0.0.1:54321",
    SUPABASE_SERVICE_ROLE_KEY: "test-service-key",
    SUPABASE_ANON_KEY: "test-anon-key",
    VAPID_PUBLIC_KEY: keys.publicKey,
    VAPID_PRIVATE_KEY: keys.privateKey,
    VAPID_SUBJECT: "mailto:test@example.com",
  };
  const previous = new Map(Object.keys(env).map((key) => [key, Deno.env.get(key)]));
  for (const [key, value] of Object.entries(env)) Deno.env.set(key, value);
  const deleted: string[] = [];
  const sent: string[] = [];
  const subscriptions = outcomes.map((_, index) => ({
    id: `device-${index}`, endpoint: `https://push.example.com/${index}`, p256dh: "test", auth: "test",
  }));
  const receipts = new Map<string,Record<string,unknown>>();
  const fetchStub = stub(globalThis, "fetch", (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (options.bearer) {
      const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
      // The alternate JWT must reach PostgREST unchanged, including on receipt writes.
      if (headers.get("Authorization") !== `Bearer ${options.bearer}` || options.rejectBearer) {
        return Promise.resolve(Response.json({ message: "Unauthorized" }, { status: 401 }));
      }
    }
    const method = init?.method ?? (input instanceof Request ? input.method : "GET");
    if (url.pathname.endsWith("/mutation_receipts")) {
      const body = JSON.parse(String(init?.body ?? "{}"));
      const device = body.actor_id ?? url.searchParams.get("actor_id")?.slice(3);
      const prior = receipts.get(device);
      if (method === "GET") return Promise.resolve(Response.json(prior));
      if (method === "POST" && prior) return Promise.resolve(Response.json({code:"23505"},{status:409}));
      if (method === "DELETE") receipts.delete(device);
      else receipts.set(device,{...prior,...body});
      return Promise.resolve(new Response(null,{status:204}));
    }
    if (url.pathname.endsWith("/notification_preferences")) {
      return Promise.resolve(Response.json(
        options.preferenceError ? { message: "unavailable" } : { push_notifications: !options.disabled },
        { status: options.preferenceError ? 503 : 200 },
      ));
    }
    if (url.pathname.endsWith("/push_subscriptions")) {
      if (method === "DELETE") {
        deleted.push(url.searchParams.get("id") ?? "");
        return Promise.resolve(new Response(null, { status: options.cleanupError ? 503 : 204 }));
      }
      return Promise.resolve(Response.json(subscriptions));
    }
    throw new Error(`Unexpected network request: ${url.pathname}`);
  });
  const pushStub = stub(webpush, "sendNotification", (subscription) => {
    sent.push(subscription.endpoint);
    const index = Number(new URL(subscription.endpoint).pathname.slice(1));
    const outcome = outcomes[index];
    if (outcome === 201) return Promise.resolve({ statusCode: 201, body: "", headers: {} });
    const error = new Error(outcome === "misleading-message" ? "Upstream request 410 timed out" : "Push request failed");
    if (typeof outcome === "number") Object.assign(error, { statusCode: outcome });
    return Promise.reject(error);
  });
  try {
    await verify(() => handlePushNotification(new Request("http://localhost/push", {
      method: "POST", headers: { Authorization: `Bearer ${options.bearer ?? "test-service-key"}`, "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    })), deleted, sent);
  } finally {
    pushStub.restore();
    fetchStub.restore();
    for (const [key, value] of previous) {
      if (value === undefined) Deno.env.delete(key);
      else Deno.env.set(key, value);
    }
  }
}

// Model the boundary after gateway verification. The stub also checks the
// credential used for each database request. No real credentials are used.
function gatewayBearer(role: string) {
  const claims = btoa(JSON.stringify({ role, exp: Math.floor(Date.now() / 1000) + 300 }));
  return `test.${claims}.signature`;
}

Deno.test("a separately issued service JWT delivers using the caller's database authority", async () => {
  await withDelivery([201], async (call, _deleted, sent) => {
    assertEquals((await call()).status, 200);
    assertEquals(sent.length, 1);
  }, { bearer: gatewayBearer("service_role") });
});

Deno.test("a rejected database credential cannot use the runtime key to send", async () => {
  await withDelivery([201], async (call, _deleted, sent) => {
    assertEquals((await call()).status, 401);
    assertEquals(sent, []);
  }, { bearer: gatewayBearer("service_role"), rejectBearer: true });
});

for (const role of ["anon", "authenticated"]) {
  Deno.test(`push rejects a ${role} token even if the gateway accepted it`, async () => {
    await withDelivery([201], async (call, _deleted, sent) => {
      assertEquals((await call()).status, 401);
      assertEquals(sent, []);
    }, { bearer: gatewayBearer(role) });
  });
}

for (const failure of [429, 503, "network", "misleading-message"] as const) {
  Deno.test(`push failure ${failure} remains retryable and does not delete subscriptions`, async () => {
    await withDelivery([failure], async (call, deleted) => {
      assertEquals((await call()).status, 503);
      assertEquals(deleted, []);
    });
  });
}

Deno.test("mixed success and failure retains the queue message until recovery", async () => {
  const outcomes = [201, 503];
  await withDelivery(outcomes, async (call, _removed, sent) => {
    const message: QueueMessage = {
      msg_id: 42, read_ct: 1, enqueued_at: "2026-09-20T00:00:00Z", vt: "2026-09-20T00:01:00Z",
      message: payload, headers: null,
    };
    const deleted: number[] = [];
    const client = {
      read: () => Promise.resolve({ data: [message], error: null }),
      invoke: async () => {
        const response = await call();
        return { error: response.ok ? null : { message: `HTTP ${response.status}` } };
      },
      deleteMessage: (_queue: string, id: number) => {
        deleted.push(id);
        return Promise.resolve({ error: null });
      },
      expireMessage: () => Promise.reject(new Error("Fresh message should not expire")),
      archiveMessage: () => Promise.reject(new Error("Unexpected archive before retry limit")),
    };
    const options = { maxBatches: 1, now: () => Date.parse(message.vt), log: () => {} };
    const first = await runDrainLoopForQueue(client, "notifications", options);
    assertEquals(first.failed, 1);
    assertEquals(deleted, []);
    outcomes[1] = 201;
    const retry = await runDrainLoopForQueue(client, "notifications", options);
    assertEquals(retry.processed, 1);
    assertEquals(deleted, [42]);
    assertEquals(sent.filter(endpoint=>endpoint.endsWith("/0")).length,1);
    assertEquals(sent.filter(endpoint=>endpoint.endsWith("/1")).length,2);
  });
});

Deno.test("404 and 410 expire subscriptions and allow the queue to acknowledge", async () => {
  await withDelivery([404, 410, 201], async (call, deleted) => {
    const response = await call();
    assertEquals(response.status, 200);
    assertEquals(await response.json(), { success: true, sent: 1, failed: 2, cleaned: 2 });
    assertEquals(deleted, ["in.(device-0,device-1)"]);
  });
});

Deno.test("preference lookup failures retry without sending against an unknown opt-out", async () => {
  await withDelivery([201], async (call, _deleted, sent) => {
    assertEquals((await call()).status, 503);
    assertEquals(sent, []);
  }, { preferenceError: true });
});

Deno.test("explicit push opt-out acknowledges without sending", async () => {
  await withDelivery([201], async (call, _deleted, sent) => {
    assertEquals((await call()).status, 200);
    assertEquals(sent, []);
  }, { disabled: true });
});

Deno.test("no registered devices is an intentional acknowledgement", async () => {
  await withDelivery([], async (call, _deleted, sent) => {
    assertEquals((await call()).status, 200);
    assertEquals(sent, []);
  });
});

Deno.test("expired-subscription cleanup failures preserve retry", async () => {
  await withDelivery([410], async (call) => {
    assertEquals((await call()).status, 503);
  }, { cleanupError: true });
});
