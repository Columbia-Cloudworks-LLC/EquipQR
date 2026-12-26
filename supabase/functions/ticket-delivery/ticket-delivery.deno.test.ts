import { assert, assertEquals } from "jsr:@std/assert@1";
import { __testables } from "./index.ts";
const { authorized, formatIssue } = __testables;

Deno.test("only the designated private workflow is trusted", () => {
  const claims = {
    repository: "Columbia-Cloudworks-LLC/EquipQR-Support",
    repository_id: "1512803788",
    repository_visibility: "private",
    event_name: "schedule",
    ref: "refs/heads/main",
    workflow_ref:
      "Columbia-Cloudworks-LLC/EquipQR-Support/.github/workflows/tickets.yml@refs/heads/main",
  };
  assert(authorized(claims));
  for (const field of Object.keys(claims)) {
    assert(!authorized({ ...claims, [field]: "other" }));
  }
});

Deno.test("issue is filterable and carries a durable marker with no active mentions", () => {
  const issue = formatIssue({
    id: crypto.randomUUID(),
    created_at: new Date().toISOString(),
    metadata: { diagnostics: false },
    description: "I could not save @someone <img> ```\n#123",
  }, []);
  assertEquals(issue.labels, [
    "user-reported",
    "triage",
    "branch:preview",
    "instance:preview",
  ]);
  assert(issue.body.endsWith(issue.marker));
  assert(!issue.body.includes("@someone") && !issue.body.includes("<img>"));
  assert(!issue.title.includes("#123"));
  assert(!issue.body.includes("Server activity"));
});
