import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import { directorySnapshot } from "./snapshot.ts";

const user = (id: string) => ({ id, primaryEmail: id + "@example.test" });
const first = () => Response.json({ users: [user("a")], nextPageToken: "next" });
for (const [label, last] of Object.entries({
  throttled: () => new Response(null, { status: 429 }),
  truncated: () => new Response("{"),
  incomplete: () => Response.json({}),
  repeated: () => Response.json({ users: [user("b")], nextPageToken: "next" }),
  duplicate: () => Response.json({ users: [user("a")] }),
  foreign: () => Response.json({ users: [{ id: "b", primaryEmail: "b@other.test" }] }),
})) {
  Deno.test("no directory snapshot on " + label + " final page", async () => {
    await assertRejects(() => directorySnapshot("example.test", cursor => Promise.resolve(cursor ? last() : first())));
  });
}
Deno.test("returns all pages only at completion", async () => {
  const result = await directorySnapshot("example.test", cursor =>
    Promise.resolve(cursor ? Response.json({ users: [user("b")] }) : first()));
  assertEquals(result.users, [user("a"), user("b")]);
});
