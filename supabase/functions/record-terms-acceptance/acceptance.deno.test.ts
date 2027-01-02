import { createClient } from "npm:@supabase/supabase-js@2.45.0";
import { saveAcceptance } from "./acceptance.ts";

Deno.test("same-policy signups and retries preserve the first evidence for each account", async () => {
  const ids: string[] = [];
  const admin = createClient("https://example.invalid", "test", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: (input, init) => {
        const url = new URL(String(input));
        const prefer = new Headers(init?.headers).get("prefer");
        if (url.searchParams.get("on_conflict") !== "id" || !prefer?.includes("resolution=ignore-duplicates")) {
          throw new Error("A duplicate would replace or fail the original acceptance");
        }
        ids.push(JSON.parse(String(init?.body)).id);
        return Promise.resolve(new Response(null, { status: 201 }));
      },
    },
  });

  const writes = await Promise.all([
    saveAcceptance(admin, "account-a", "192.0.2.1", "first browser"),
    saveAcceptance(admin, "account-a", "192.0.2.2", "second browser"),
  ]);
  writes.push(await saveAcceptance(admin, "account-b", "192.0.2.1", "first browser"));
  for (const { error } of writes) if (error) throw new Error(error.message);
  if (ids.length !== 3 || !ids[0] || ids[0] !== ids[1] || ids[0] === ids[2]) {
    throw new Error("The key must be stable per account and policy pair");
  }
});
