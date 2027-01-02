import { createClient } from "npm:@supabase/supabase-js@2.45.0";
import { quickFormLocationAllowed, type ResolvedQuickForm } from "./quick-form-public-auth.ts";

const form: ResolvedQuickForm = {
  id: "test-form",
  organization_id: "sample-shop",
  name: "Inspection",
  description: null,
  form_data: { collectLocation: true },
  is_active: true,
  organization_name: "Sample",
};

for (const allowed of [true, false, null]) {
  Deno.test("Quick form checks resolved shop GPS permission: " + allowed, async () => {
    let requested = "";
    const admin = createClient("https://example.invalid", "test", {
      auth: { persistSession: false, autoRefreshToken: false },
      global: {
        fetch: (input) => {
          requested = String(input);
          const rows = allowed === null ? [] : [{ scan_location_collection_enabled: allowed }];
          return Promise.resolve(Response.json(rows));
        },
      },
    });
    const result = await quickFormLocationAllowed(admin, form);
    const url = new URL(requested);
    if (url.searchParams.get("id") !== "eq.sample-shop" ||
      url.searchParams.get("select") !== "scan_location_collection_enabled") {
      throw new Error("Expected one flag scoped to the resolved organization");
    }
    if (result !== (allowed === true)) throw new Error("GPS permission mismatch");
  });
}
