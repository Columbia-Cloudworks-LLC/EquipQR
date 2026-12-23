import { assertEquals } from "jsr:@std/assert@1";
import { isTurnstileRequired, verifyTurnstile } from "./turnstile-gate.ts";

const site = "https://equipqr.app";
const fixture = {
  success: true,
  action: "privacy_request",
  hostname: "equipqr.app",
};
const env = {
  SUPABASE_URL: "https://fixture.supabase.co",
  PUBLIC_SITE_URL: site,
  TURNSTILE_SECRET_KEY: "fixture-do-not-use",
  DENO_DEPLOYMENT_ID: "fixture",
};

async function isolated(test: () => Promise<void>): Promise<void> {
  const previous = Object.keys(env).map((key) =>
    [key, Deno.env.get(key)] as const
  );
  const fetch = globalThis.fetch;
  try {
    for (const [name, value] of Object.entries(env)) Deno.env.set(name, value);
    await test();
  } finally {
    globalThis.fetch = fetch;
    for (const [name, value] of previous) {
      if (value === undefined) Deno.env.delete(name);
      else Deno.env.set(name, value);
    }
  }
}

Deno.test("only the local stack can skip verification with no key", () =>
  isolated(async () => {
    Deno.env.delete("TURNSTILE_SECRET_KEY");
    assertEquals(isTurnstileRequired(), true);
    assertEquals(await verifyTurnstile("token", "privacy_request"), false);
    Deno.env.set("SUPABASE_URL", "http://kong:8000");
    assertEquals(isTurnstileRequired(), true);
    Deno.env.delete("DENO_DEPLOYMENT_ID");
    assertEquals(isTurnstileRequired(), false);
    assertEquals(await verifyTurnstile(undefined, "quick_form"), true);
    Deno.env.set("SUPABASE_URL", "http://localhost.example.com");
    assertEquals(isTurnstileRequired(), true);
  }));

Deno.test("malformed tokens and missing or unsafe server settings never contact Cloudflare", () =>
  isolated(async () => {
    let calls = 0;
    globalThis.fetch = () => {
      calls++;
      return Promise.resolve(Response.json(fixture));
    };
    for (
      const token of [
        null,
        undefined,
        "",
        "  ",
        false,
        42,
        {},
        [],
        "a".repeat(2049),
      ]
    ) {
      assertEquals(await verifyTurnstile(token, "privacy_request"), false);
    }
    for (
      const origin of [
        "",
        "garbage",
        "http://localhost",
        "https://equipqr.app.example.org",
      ]
    ) {
      Deno.env.set("PUBLIC_SITE_URL", origin);
      assertEquals(await verifyTurnstile("token", "privacy_request"), false);
    }
    Deno.env.set("PUBLIC_SITE_URL", site);
    Deno.env.set("TURNSTILE_SECRET_KEY", "1x0000000000000000000000000000000AA");
    assertEquals(await verifyTurnstile("token", "privacy_request"), false);
    assertEquals(calls, 0);
  }));

Deno.test("binds each single-use token to the submitted form and deployment", () =>
  isolated(async () => {
    for (const hostname of ["equipqr.app", "preview.equipqr.app"]) {
      Deno.env.set("PUBLIC_SITE_URL", "https://" + hostname);
      for (
        const action of [
          "privacy_request",
          "operator_check_in",
          "quick_form",
        ] as const
      ) {
        const token = "synthetic-" + action;
        let calls = 0;
        globalThis.fetch = (url, init) => {
          assertEquals(
            url,
            "https://challenges.cloudflare.com/turnstile/v0/siteverify",
          );
          assertEquals(init?.method, "POST");
          assertEquals(init?.redirect, "error");
          assertEquals(
            init?.body?.toString(),
            new URLSearchParams({
              secret: env.TURNSTILE_SECRET_KEY,
              response: token,
            }).toString(),
          );
          calls++;
          return Promise.resolve(
            Response.json({ hostname, action, success: calls === 1 }),
          );
        };
        assertEquals(await verifyTurnstile(token, action), true);
        assertEquals(await verifyTurnstile(token, action), false);
        assertEquals(calls, 2);
      }
    }
  }));

Deno.test("rejects mismatches, non-boolean success, non-2xx, parse errors and transport failures", () =>
  isolated(async () => {
    for (
      const response of [
        Response.json({ ...fixture, success: "true" }),
        Response.json({ ...fixture, action: "quick_form" }),
        Response.json({ ...fixture, hostname: "preview.equipqr.app" }),
        Response.json({ ...fixture, hostname: "equipqr.app.example.com" }),
        Response.json({ success: true }),
        Response.json(fixture, { status: 503 }),
        new Response("invalid json"),
        null,
      ]
    ) {
      globalThis.fetch = () =>
        response
          ? Promise.resolve(response)
          : Promise.reject(new Error("timeout"));
      assertEquals(await verifyTurnstile("token", "privacy_request"), false);
    }
  }));
