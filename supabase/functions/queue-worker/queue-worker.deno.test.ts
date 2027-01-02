import { assertEquals } from "jsr:@std/assert@1";
import {
  type DrainClient,
  type DrainResult,
  drainSucceeded,
  type QueueMessage,
  runDrainLoop,
  runDrainLoopForQueue,
} from "./index.ts";

/**
 * Drain-loop contract tests for `queue-worker` (notifications + exports).
 */

const SAMPLE_MESSAGE = (
  msgId: number,
  body: Record<string, unknown> = { hello: "world" },
): QueueMessage => ({
  msg_id: msgId,
  read_ct: 1,
  enqueued_at: new Date().toISOString(),
  vt: new Date(Date.now() + 60_000).toISOString(),
  message: body,
  headers: null,
});

interface CallLog {
  reads: { queueName: string; qty: number; vt: number }[];
  invokes: { queueName: string; payload: Record<string, unknown> }[];
  deletes: { queueName: string; msgId: number }[];
  expiries: { queueName: string; msgId: number; attempt: number }[];
  archives: { queueName: string; msgId: number }[];
}

function buildStubClient(
  batchesByQueue: Record<string, QueueMessage[][]>,
  options: {
    invokeError?: { message: string };
    permanentFailure?: boolean;
    deleteError?: { message: string };
    readError?: { message: string; code?: string };
    archiveError?: { message: string };
  } = {},
): { client: DrainClient; calls: CallLog } {
  const calls: CallLog = { reads: [], invokes: [], deletes: [], expiries: [], archives: [] };
  const batchIdx: Record<string, number> = {};

  const client: DrainClient = {
    read: (queueName, qty, vt) => {
      calls.reads.push({ queueName, qty, vt });
      if (options.readError) {
        return Promise.resolve({ data: null, error: options.readError });
      }
      const idx = batchIdx[queueName] ?? 0;
      batchIdx[queueName] = idx + 1;
      const batches = batchesByQueue[queueName] ?? [];
      const next = batches[idx] ?? [];
      return Promise.resolve({ data: next, error: null });
    },
    invoke: (queueName, payload) => {
      calls.invokes.push({ queueName, payload });
      if (options.invokeError) {
        return Promise.resolve({
          error: options.invokeError,
          permanentFailure: options.permanentFailure,
        });
      }
      return Promise.resolve({ error: null });
    },
    deleteMessage: (queueName, msgId) => {
      calls.deletes.push({ queueName, msgId });
      return Promise.resolve({ error: options.deleteError ?? null });
    },
    expireMessage: (queueName, msgId, attempt) => {
      calls.expiries.push({ queueName, msgId, attempt });
      return Promise.resolve(options.archiveError ? "failed" : "archived");
    },
    archiveMessage: (queueName, msgId) => {
      calls.archives.push({ queueName, msgId });
      return Promise.resolve({ error: options.archiveError ?? null });
    },
  };

  return { client, calls };
}

const silentLog = (): void => {
  // suppress structured logs during tests
};

for (const archiveError of [undefined, { message: "archive unavailable" }]) {
  Deno.test(`exhausted notification is archived without resending; archive error=${!!archiveError}`, async () => {
    const message = { ...SAMPLE_MESSAGE(55), read_ct: 6 };
    const { client, calls } = buildStubClient({ notifications: [[message]] }, { archiveError });
    const result = await runDrainLoopForQueue(client, "notifications", { log: silentLog });
    assertEquals(result.failed, 1);
    assertEquals(calls.archives, [{ queueName: "notifications", msgId: 55 }]);
    assertEquals(calls.invokes, []);
    assertEquals(calls.deletes, []);
  });
}

Deno.test("fifth notification attempt can still deliver and acknowledge", async () => {
  const { client, calls } = buildStubClient({ notifications: [[{ ...SAMPLE_MESSAGE(56), read_ct: 5 }]] });
  const result = await runDrainLoopForQueue(client, "notifications", { log: silentLog });
  assertEquals(result.processed, 1);
  assertEquals(calls.deletes, [{ queueName: "notifications", msgId: 56 }]);
  assertEquals(calls.archives, []);
});

Deno.test("export attempts come from queue reads, overriding message data", async () => {
  const msg = { ...SAMPLE_MESSAGE(11, { delivery_attempt: 1 }), read_ct: 3 };
  const { client, calls } = buildStubClient({ exports: [[msg]] });
  await runDrainLoopForQueue(client, "exports", { log: silentLog });
  assertEquals(calls.invokes[0].payload.delivery_attempt, 3);
});

Deno.test("notification retry limit does not change export retries", async () => {
  const { client, calls } = buildStubClient({ exports: [[{ ...SAMPLE_MESSAGE(57), read_ct: 8 }]] });
  const result = await runDrainLoopForQueue(client, "exports", { log: silentLog });
  assertEquals(result.processed, 1);
  assertEquals(calls.invokes.length, 1);
  assertEquals(calls.archives, []);
});

Deno.test(
  "happy path: each message produces read + invoke + delete exactly once, then queue drains",
  async () => {
    const { client, calls } = buildStubClient({
      notifications: [[SAMPLE_MESSAGE(1), SAMPLE_MESSAGE(2), SAMPLE_MESSAGE(3)]],
    });

    const result = await runDrainLoopForQueue(client, "notifications", {
      maxBatches: 5,
      batchSize: 10,
      vtSeconds: 60,
      log: silentLog,
    });

    assertEquals(result.processed, 3);
    assertEquals(result.failed, 0);
    assertEquals(calls.invokes.length, 3);
    assertEquals(calls.deletes.map((d) => d.msgId), [1, 2, 3]);
  },
);

Deno.test(
  "invoke failure without permanentFailure skips delete (retry via vt)",
  async () => {
    const { client, calls } = buildStubClient(
      { notifications: [[SAMPLE_MESSAGE(10)]] },
      { invokeError: { message: "downstream 500" } },
    );

    const result = await runDrainLoopForQueue(client, "notifications", {
      maxBatches: 2,
      batchSize: 10,
      log: silentLog,
    });

    assertEquals(result.processed, 0);
    assertEquals(result.failed, 1);
    assertEquals(calls.deletes.length, 0);
  },
);

Deno.test(
  "permanentFailure ACKs (deletes) so poison messages do not retry forever",
  async () => {
    const { client, calls } = buildStubClient(
      { exports: [[SAMPLE_MESSAGE(42, { export_log_id: "x" })]] },
      { invokeError: { message: "invalid payload" }, permanentFailure: true },
    );

    const result = await runDrainLoopForQueue(client, "exports", {
      maxBatches: 2,
      batchSize: 10,
      log: silentLog,
    });

    assertEquals(result.processed, 0);
    assertEquals(result.failed, 1);
    assertEquals(calls.deletes.length, 1);
    assertEquals(calls.deletes[0]?.msgId, 42);
  },
);

Deno.test(
  "multi-queue drain processes exports then notifications",
  async () => {
    const { client, calls } = buildStubClient({
      exports: [[SAMPLE_MESSAGE(1, { export_log_id: "a" })]],
      notifications: [[SAMPLE_MESSAGE(2, { user_id: "u" })]],
    });

    const result: DrainResult = await runDrainLoop(client, {
      maxBatches: 5,
      batchSize: 10,
      log: silentLog,
      queues: ["exports", "notifications"],
    });

    assertEquals(drainSucceeded(result), true);
    assertEquals(result.processed, 2);
    assertEquals(result.queues.exports?.processed, 1);
    assertEquals(result.queues.notifications?.processed, 1);
    assertEquals(calls.reads[0]?.queueName, "exports");
    assertEquals(
      calls.reads.some((r) => r.queueName === "notifications"),
      true,
    );
  },
);

Deno.test("only healthy scans of both queues qualify for a heartbeat", async () => {
  const idle = buildStubClient({});
  assertEquals(drainSucceeded(await runDrainLoop(idle.client, { log: silentLog })), true);
  const partial = await runDrainLoop(idle.client, { queues: ["exports"], log: silentLog });
  assertEquals(drainSucceeded(partial), false);

  const broken = buildStubClient({}, { readError: { message: "cannot read" } });
  const read = idle.client.read;
  idle.client.read = (queue, qty, vt) =>
    (queue === "exports" ? broken.client.read : read)(queue, qty, vt);
  const result = await runDrainLoop(idle.client, { log: silentLog });
  assertEquals(result.failed, 0);
  assertEquals(result.queues.exports.readFailed, true);
  assertEquals(result.queues.notifications.batches, 1);
  assertEquals(drainSucceeded(result), false);

  const missing = buildStubClient({});
  missing.client.read = () => Promise.resolve({ data: null, error: null });
  assertEquals(drainSucceeded(await runDrainLoop(missing.client, { log: silentLog })), false);

  const failed = buildStubClient({ notifications: [[SAMPLE_MESSAGE(9)]] }, {
    invokeError: { message: "temporary failure" },
  });
  assertEquals(drainSucceeded(await runDrainLoop(failed.client, { log: silentLog })), false);
});

Deno.test("read error stops draining that queue", async () => {
  const { client, calls } = buildStubClient(
    { notifications: [[SAMPLE_MESSAGE(1)]] },
    { readError: { message: "extension missing", code: "42883" } },
  );

  const result = await runDrainLoopForQueue(client, "notifications", {
    maxBatches: 5,
    log: silentLog,
  });

  assertEquals(result.processed, 0);
  assertEquals(calls.invokes.length, 0);
});

Deno.test("delete failure counts as failed after successful invoke", async () => {
  const { client } = buildStubClient(
    { notifications: [[SAMPLE_MESSAGE(7)]] },
    { deleteError: { message: "delete failed" } },
  );

  const result = await runDrainLoopForQueue(client, "notifications", {
    maxBatches: 2,
    log: silentLog,
  });

  assertEquals(result.processed, 0);
  assertEquals(result.failed, 1);
});

const epoch = Date.parse("2026-12-01T12:00:00Z");
for (const [queue, hours] of [["notifications", 1], ["exports", 24]] as const) {
  Deno.test(`${queue} expires only beyond ${hours}h, including never-attempted work`, async () => {
    const atLimit = epoch - hours * 3_600_000;
    const messages = [1, 0, -1].map((delta, index) => ({
      ...SAMPLE_MESSAGE(index + 1, { privateData: "never log this" }),
      enqueued_at: new Date(atLimit + delta).toISOString(),
    }));
    const { client, calls } = buildStubClient({ [queue]: [messages] });
    const events: unknown[] = [];
    const result = await runDrainLoop(client, {
      now: () => epoch,
      log: (event, fields) => events.push({ event, ...fields }),
    });
    assertEquals(calls.invokes.length, 2);
    assertEquals(calls.deletes.map(({ msgId }) => msgId), [1, 2]);
    assertEquals(calls.expiries, [{ queueName: queue, msgId: 3, attempt: 1 }]);
    assertEquals(calls.archives, []);
    assertEquals(result.failed, 1);
    assertEquals(drainSucceeded(result), false);
    assertEquals(events.at(-1), {
      event: "message-expired", queue, msg_id: 3, age_seconds: hours * 3600, outcome: "archived",
    });
  });
}

Deno.test("expiry retries an archive failure without sending or acknowledging the job", async () => {
  const expired = { ...SAMPLE_MESSAGE(1), enqueued_at: new Date(0).toISOString(), read_ct: 6 };
  const { client, calls } = buildStubClient({ notifications: [[expired], [{ ...expired, read_ct: 7 }]] });
  const expire = client.expireMessage;
  client.expireMessage = () => Promise.resolve("failed");
  assertEquals((await runDrainLoop(client, { log: silentLog })).failed, 1);
  client.expireMessage = expire;
  await runDrainLoop(client, { log: silentLog });
  assertEquals(calls.expiries, [{ queueName: "notifications", msgId: 1, attempt: 7 }]);
  assertEquals(calls.invokes, []);
  assertEquals(calls.deletes, []);
  assertEquals(calls.archives, []);
});

Deno.test("an unreadable timestamp never dispatches a message or earns a heartbeat", async () => {
  const { client, calls } = buildStubClient({ exports: [[{ ...SAMPLE_MESSAGE(1), enqueued_at: "bad" }]] });
  assertEquals(drainSucceeded(await runDrainLoop(client, { log: silentLog })), false);
  assertEquals(calls.invokes, []);
  assertEquals(calls.expiries, []);
  assertEquals(calls.deletes, []);
});
