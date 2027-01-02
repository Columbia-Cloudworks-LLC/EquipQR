import { assert, assertEquals } from "jsr:@std/assert@1";
import { __testables } from "./index.ts";
import { redact, validReplay } from "../_shared/ticket-data.ts";

const { parseReport, diagnostics, exempt, readBody } = __testables;
const report = {
  requestId: crypto.randomUUID(),
  description: "Save does not work",
  metadata: {},
};
const replay = {
  duration: 900,
  height: 710,
  frames: [{ ms: 0, boxes: [[0, 0, 20, 8, 1, 2]], point: [] }],
};

Deno.test("reject missing ids, blank descriptions, oversized input and malformed metadata", async () => {
  for (
    const bad of [{ requestId: null }, { description: "    " }, {
      description: "A".repeat(5001),
    }, { metadata: [] }]
  ) {
    assertEquals(parseReport({ ...report, ...bad }), null);
  }
  assertEquals(
    await readBody(
      new Request("http://localhost", {
        method: "POST",
        body: "x".repeat(1_050_001),
      }),
    ),
    null,
  );
});

Deno.test("only replay geometry with affirmative consent survives parsing", () => {
  const input = {
    ...report,
    evidence: { replay: { ...replay, html: "secret" } },
  };
  assertEquals(parseReport(input), null);
  const safe = parseReport({ ...input, includeReplay: true });
  assert(safe);
  assert(!JSON.stringify(safe).includes("secret"));
  assert(
    !validReplay({
      ...replay,
      frames: [{ ms: 0, boxes: [["<script>"]], point: [] }],
    }),
  );
  assertEquals(
    parseReport({
      ...report,
      includeScreenshot: true,
      evidence: { screenshot: "/9j/INVALID" },
    }),
    null,
  );
});

Deno.test("diagnostics ignore arbitrary values and cannot set the branch", () => {
  const raw = {
    branch: "main",
    appVersion: "1.2.3",
    currentUrl: "/dashboard/equipment/secret?q=secret",
    recentErrors: ["Network error", "secret"],
    failedQueries: ["secret", "equipment"],
    browser: "secret",
  };
  const safe = diagnostics(raw, true);
  assertEquals(safe.failedQueries, ["equipment"]);
  assertEquals(safe.recentErrors, ["Network error"]);
  assertEquals(diagnostics(raw, false).recentErrors, []);
  assert(!JSON.stringify(safe).match(/secret|branch/));
  assert(
    !redact("Bearer secret\napi_key=secret\nCookie: secret\nname@example.org")
      .match(/secret\n|example/),
  );
});

Deno.test("fixture exemption is preview-only and requires a confirmed account", () => {
  const fixture = {
    id: "bb0e8400-e29b-41d4-a716-446655440001",
    email_confirmed_at: "2026-01-01",
  };
  assert(exempt(fixture, true));
  assert(!exempt({ ...fixture, email_confirmed_at: undefined }, true));
  assert(!exempt(fixture, false));
  assert(!exempt({ ...fixture, id: crypto.randomUUID() }, true));
});
