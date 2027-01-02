import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import { parseImport } from "./input.ts";

const request = (body: unknown, type = "application/json") => new Request("http://localhost", {
  method: "POST", headers: { "Content-Type": type }, body: JSON.stringify(body),
});
const body = { dryRun: false, organizationId: crypto.randomUUID(), teamId: null, importId: "test",
  chunkIndex: 0, mappings: [{ header: "Serial", mappedTo: "serial" }], rows: [{ Serial: "10" }] };

Deno.test("imports accept only flat, bounded UTF-8 records with one canonical mapping", async () => {
  assertEquals((await parseImport(request(body))).cells, 1);
  await assertRejects(() => parseImport(request(body, "text/plain")));
  await assertRejects(() => parseImport(request(body, "application/json;charset=utf-16")));
  for (const rows of [[{ Serial: [] }], [{ Serial: "x".repeat(8193) }], Array(501).fill({ Serial: "10" })]) {
    await assertRejects(() => parseImport(request({ ...body, rows })));
  }
  for (const customKey of ["", "__proto__", "Constructor", "prototype"]) {
    await assertRejects(() => parseImport(request({ ...body, mappings: [{ header: "Serial", mappedTo: "custom", customKey }] })));
  }
  await assertRejects(() => parseImport(request({ ...body, mappings: [...body.mappings, { header: "Ｓerial", mappedTo: "skip" }] })));
});

Deno.test("wizard preview and later chunks share the same normalized columns", async () => {
  const mappings = [
    { header: "Serial", mappedTo: "serial", isDuplicate: false, duplicateIndex: 0 },
    { header: "Unit #", mappedTo: "custom", customKey: "unit" },
  ];
  const sample = { ...body, mappings, rows: Array(500).fill({ Serial: "09", "Unit #": "A" }) };
  assertEquals((await parseImport(request({ ...sample, chunkIndex: 19 }))).cells, 1000);
  const preview = { ...sample, dryRun: true, rows: sample.rows.slice(0, 100), chunkIndex: undefined };
  assertEquals((await parseImport(request(preview))).cells, 200);
  await assertRejects(() => parseImport(request({ ...sample, dryRun: true })));
  await assertRejects(() => parseImport(request({ ...sample, chunkIndex: 20 })));
  await assertRejects(() => parseImport(new Request("http://localhost", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: new Uint8Array([0xff]),
  })));
});
