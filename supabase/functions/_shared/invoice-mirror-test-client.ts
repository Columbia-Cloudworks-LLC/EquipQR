import { createClient } from "npm:@supabase/supabase-js@2.45.0";

export function mirrorClient(fail = false) {
  const calls: {p_org: string; p_invoice: string; p_realm: string; p_order: string | null; p_data: Record<string, unknown>}[] = [];
  const client = createClient("http://fixture.invalid", "test", {
    auth: {persistSession:false,autoRefreshToken:false},
    global: {fetch: async (input, init) => {
      if (!String(input).endsWith("/rpc/reflect_invoice")) throw new Error("Unexpected invoice endpoint");
      calls.push(JSON.parse(String(init?.body)));
      return fail ? Response.json({message:"db write error"}, {status:400}) : Response.json(1);
    }},
  });
  return { client, calls };
}
