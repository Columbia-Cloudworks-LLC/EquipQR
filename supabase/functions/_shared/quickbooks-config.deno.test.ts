import { assertEquals, assertThrows } from "jsr:@std/assert@1";
import {
  getIntuitTid,
  QBO_API_BASE_PRODUCTION,
  QBO_API_BASE_SANDBOX,
  resolveQboApiBase,
} from "./quickbooks-config.ts";

function clearQboEnv(): void {
  Deno.env.delete("QBO_API_BASE");
  Deno.env.delete("QBO_USE_SANDBOX");
}

Deno.test("resolveQboApiBase defaults to production", () => {
  clearQboEnv();
  assertEquals(resolveQboApiBase(), QBO_API_BASE_PRODUCTION);
});

Deno.test("resolveQboApiBase uses sandbox when QBO_USE_SANDBOX=true", () => {
  clearQboEnv();
  Deno.env.set("QBO_USE_SANDBOX", "true");
  try {
    assertEquals(resolveQboApiBase(), QBO_API_BASE_SANDBOX);
  } finally {
    Deno.env.delete("QBO_USE_SANDBOX");
  }
});

Deno.test("resolveQboApiBase honors QBO_API_BASE override", () => {
  clearQboEnv();
  Deno.env.set("QBO_API_BASE", "https://custom.example.com/");
  try {
    assertEquals(resolveQboApiBase(), "https://custom.example.com");
  } finally {
    Deno.env.delete("QBO_API_BASE");
  }
});

Deno.test("resolveQboApiBase rejects a live API override in sandbox mode", () => {
  clearQboEnv();
  Deno.env.set("QBO_USE_SANDBOX", "true");
  Deno.env.set("QBO_API_BASE", QBO_API_BASE_PRODUCTION);
  try {
    assertThrows(() => resolveQboApiBase(), Error, "QBO_API_BASE conflicts with QBO_USE_SANDBOX");
  } finally {
    clearQboEnv();
  }
});

Deno.test("getIntuitTid accepts QuickBooks responses with or without a tracking ID", () => {
  assertEquals(getIntuitTid(new Response(null, { headers: { intuit_tid: "test-id" } })), "test-id");
  assertEquals(getIntuitTid(new Response(null)), null);
});
