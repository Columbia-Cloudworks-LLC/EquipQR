import { assert, assertEquals } from "jsr:@std/assert@1";
import { reportJobSuccess } from "./better-stack-heartbeat.ts";

const key = "BETTER_STACK_QUEUE_HEARTBEAT_URL";
const testUrl = "https://incidents.betterstack.com/api/v1/heartbeat/local_test_only";

Deno.test("heartbeats are optional, bounded and contain no job or user data", async () => {
  const original = Deno.env.get(key);
  const savedFetch = globalThis.fetch;
  const savedWarn = console.warn;
  const warnings: string[] = [];
  const calls: Request[] = [];
  try {
    globalThis.fetch = (input, init) => {
      calls.push(new Request(input, init));
      return Promise.resolve(new Response("ok"));
    };
    console.warn = (...args) => warnings.push(JSON.stringify(args));
    Deno.env.delete(key);
    await reportJobSuccess("queue-worker");
    assertEquals(warnings.length, 0);
    for (const invalid of ["https://example.invalid/other", testUrl + "/fail", testUrl + "?x=1"]) {
      Deno.env.set(key, invalid);
      await reportJobSuccess("queue-worker");
    }
    assertEquals(calls.length, 0);
    Deno.env.set(key, testUrl);
    await reportJobSuccess("queue-worker");
    assertEquals(calls.length, 1);
    const [ping] = calls;
    assertEquals(ping.url, testUrl);
    assertEquals(ping.method, "GET");
    assertEquals(ping.redirect, "error");
    assertEquals([...ping.headers], []);
    assertEquals(ping.body, null);
    assert(!ping.signal.aborted);

    globalThis.fetch = () => Promise.resolve(new Response("not available", { status: 503 }));
    await reportJobSuccess("queue-worker");
    globalThis.fetch = () => Promise.reject(new Error(testUrl));
    await reportJobSuccess("queue-worker");
    // An aborted fetch must not retry work or print the heartbeat URL.
    globalThis.fetch = (_input, init) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new Error(testUrl)), { once: true });
    });
    await reportJobSuccess("queue-worker");
    assertEquals(warnings.length, 6);
    assert(!warnings.join("").includes("local_test_only"));
  } finally {
    globalThis.fetch = savedFetch;
    console.warn = savedWarn;
    if (original === undefined) Deno.env.delete(key);
    else Deno.env.set(key, original);
  }
});

Deno.test("the Edge runtime owns the ping and a shutdown never triggers a second request", async () => {
  const runtime = Object.getOwnPropertyDescriptor(globalThis, "EdgeRuntime");
  const savedFetch = globalThis.fetch;
  const original = Deno.env.get(key);
  const tasks: Promise<void>[] = [];
  let calls = 0;
  try {
    Deno.env.set(key, testUrl);
    globalThis.fetch = () => {
      calls++;
      return Promise.resolve(new Response(null, { status: 204 }));
    };
    const edge = { waitUntil: (task: Promise<void>) => { tasks.push(task); } };
    Object.defineProperty(globalThis, "EdgeRuntime", { configurable: true, value: edge });
    await reportJobSuccess("queue-worker");
    assertEquals(tasks.length, 1);
    await tasks[0];
    assertEquals(calls, 1);

    edge.waitUntil = () => { throw new Error("runtime shutting down"); };
    await reportJobSuccess("queue-worker");
    assertEquals(calls, 2);
  } finally {
    if (runtime) Object.defineProperty(globalThis, "EdgeRuntime", runtime);
    else Reflect.deleteProperty(globalThis, "EdgeRuntime");
    globalThis.fetch = savedFetch;
    if (original === undefined) Deno.env.delete(key);
    else Deno.env.set(key, original);
  }
});
