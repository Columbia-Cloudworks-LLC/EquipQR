import { assertEquals } from "jsr:@std/assert@1";
import { organizationName } from "./organization-name.ts";

Deno.test("inventory scan reads the organization name from either join shape", () => {
  const company = { name: "Riverside Repair" };
  assertEquals(organizationName(company), company.name);
  assertEquals(organizationName([company]), company.name);
});

Deno.test("inventory scan keeps its fallback when a name is unavailable", () => {
  for (const missing of [undefined, null, [], { name: "" }, [{ name: null }]]) {
    assertEquals(organizationName(missing), "Unknown");
  }
});
