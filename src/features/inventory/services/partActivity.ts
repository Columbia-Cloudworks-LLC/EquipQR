import { supabase } from '@/integrations/supabase/client';

export async function partActivity(org: string, since: string) {
  const adjusted: Record<string, string> = {};
  const links: Record<string, number> = {};
  let cursor: string | undefined;
  for (;;) {
    const result = await supabase.rpc('part_activity', { p_org: org, p_since: since, p_after: cursor });
    if (result.error) throw result.error;
    for (const row of result.data) {
      if (row.changed) adjusted[row.item] = row.changed;
      if (row.memberships) links[row.item] = row.memberships;
    }
    if (result.data.length < 500) return { adjusted, links };
    cursor = result.data[result.data.length - 1].item;
  }
}
