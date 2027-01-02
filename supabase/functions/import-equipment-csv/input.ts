import { z } from "https://esm.sh/zod@4.4.3";
import { uniqueImportKeys } from "../_shared/import-keys.ts";
import { readBoundedBody } from "../_shared/bounded-body.ts";

const mapping = z.strictObject({
  header: z.string(), mappedTo: z.enum(["name","manufacturer","model","serial","location","last_maintenance","custom","skip"]),
  customKey: z.string().max(128).optional(), isDuplicate: z.boolean().optional(), duplicateIndex: z.int().optional(),
});
const schema = z.strictObject({
  dryRun: z.boolean(), rows: z.array(z.record(z.string(), z.string().max(8192))).min(1).max(500),
  mappings: z.array(mapping).min(1).max(128), importId: z.string().regex(/^[\w-]{1,80}$/),
  organizationId: z.guid(), teamId: z.guid().nullable(), chunkIndex: z.int().min(0).max(19).optional(),
});

export async function parseImport(req: Request) {
  if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(req.headers.get("content-type") ?? "")) {
    throw new TypeError("Expected UTF-8 JSON");
  }
  const raw = await readBoundedBody(req, 6 * 1024 * 1024);
  const body = schema.parse(JSON.parse(raw, (key, value) => {
    if (["__proto__", "prototype", "constructor"].includes(key)) throw new TypeError("Reserved key");
    return value;
  }));
  const headers = body.mappings.map(m => m.header);
  const targetKeys = body.mappings.filter(m => m.mappedTo !== "skip").map(m =>
    m.mappedTo === "custom" ? (m.customKey ?? m.header) : m.mappedTo);
  if (!uniqueImportKeys(headers) || !uniqueImportKeys(targetKeys) ||
      (body.dryRun ? body.rows.length > 100 : body.chunkIndex === undefined)) {
    throw new TypeError("Invalid mappings or chunk");
  }
  const encoder = new TextEncoder();
  let bytes = body.chunkIndex ? 0 : encoder.encode(headers.join(",")).length;
  for (const row of body.rows) {
    if (Object.keys(row).length !== headers.length) throw new TypeError("Column count mismatch");
    for (const key of headers) {
      if (!Object.hasOwn(row, key) || row[key].includes("\0")) throw new TypeError("Invalid cell");
      bytes += encoder.encode(row[key]).length + 1;
    }
  }
  if (bytes > 5242880) throw new RangeError("Data limit exceeded");
  return { ...body, bytes, cells: body.rows.length * headers.length };
}
