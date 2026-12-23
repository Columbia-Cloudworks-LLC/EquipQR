import { z } from "https://esm.sh/zod@4.4.3";
import { readBoundedBody } from "../_shared/bounded-body.ts";

export const syncRequest = z.object({ organizationId: z.uuid() }).strict();
const text = z.string().max(512);
const user = z.object({
  id: z.string().min(1).max(128), primaryEmail: z.email().max(320),
  name: z.object({ fullName: text.optional(), givenName: text.optional(), familyName: text.optional() }).optional(),
  suspended: z.boolean().optional(), orgUnitPath: text.optional(),
});
const page = z.object({
  users: z.array(user).min(1).max(500),
  nextPageToken: z.string().min(1).max(4096).optional(),
});

export async function directorySnapshot(
  domain: string,
  load: (cursor: string | undefined, signal: AbortSignal) => Promise<Response>,
) {
  const signal = AbortSignal.timeout(90000);
  const users: z.infer<typeof user>[] = [];
  const ids = new Set<string>();
  const cursors = new Set<string>();
  let remaining = 6 * 1024 * 1024;
  let cursor: string | undefined;
  for (let n = 0; n < 40; n++) {
    signal.throwIfAborted();
    const response = await load(cursor, signal);
    if (!response.ok) throw new Error("Directory provider unavailable");
    const text = await readBoundedBody(response, Math.min(remaining, 2 * 1024 * 1024));
    remaining -= new TextEncoder().encode(text).length;
    const parsed = page.parse(JSON.parse(text));
    for (const entry of parsed.users) {
      if (users.length >= 10000 || ids.has(entry.id) ||
          entry.primaryEmail.split("@").pop()?.toLowerCase() !== domain.toLowerCase()) {
        throw new Error("Directory identity mismatch or limit reached");
      }
      ids.add(entry.id);
      users.push(entry);
    }
    cursor = parsed.nextPageToken;
    signal.throwIfAborted();
    if (!cursor) return { users, pagesProcessed: n + 1 };
    if (cursors.has(cursor)) throw new Error("Repeated directory cursor");
    cursors.add(cursor);
  }
  throw new Error("Directory page limit reached");
}
