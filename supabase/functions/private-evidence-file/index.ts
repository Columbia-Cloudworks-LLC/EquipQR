import {
  createAdminSupabaseClient,
  createUserSupabaseClient,
  handleCorsPreflightIfNeeded,
  requireUser,
  withCorrelationId,
} from "../_shared/supabase-clients.ts";
import { getCorsHeaders } from "../_shared/cors.ts";
import { checksum, fileLimit, matchesType } from "./files.ts";

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;

export async function handle(req: Request) {
  const preflight = handleCorsPreflightIfNeeded(req);
  if (preflight) return preflight;
  const headers = {
    ...getCorsHeaders(req),
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  };
  const fail = (status: number) => Response.json({ error: "Private document request failed." }, { status, headers });
  if (req.method !== "POST") return fail(405);
  try {
    const client = createUserSupabaseClient(req);
    const auth = await requireUser(req, client);
    if ("error" in auth) return fail(auth.status);
    const size = Number(req.headers.get("content-length"));
    if (size > fileLimit + 32768) return fail(413);
    const form = await req.formData();
    const field = (name: string) => {
      const value = form.get(name);
      return typeof value === "string" ? value.trim() : "";
    };
    const org = field("org");
    const id = field("id");
    const revision = Number(field("revision"));
    const action = field("action");
    if (!uuid.test(org) || !uuid.test(id)) return fail(400);
    const rpc = (op: string, params: Record<string, unknown>) =>
      client.rpc("private_evidence", { p_org: org, p_action: op, p_params: { id, ...params } });

    // There are no direct browser storage permissions for this bucket. The
    // privileged client moves bytes only after a user-scoped authorization.
    if (action === "download") {
      const versionId = field("versionId");
      if (!uuid.test(versionId)) return fail(400);
      const { data: record, error } = await rpc("download", { versionId });
      if (error || !record?.path?.startsWith(org + "/" + id + "/")) return fail(403);
      const { data: blob, error: failed } = await createAdminSupabaseClient()
        .storage.from("private-evidence").download(record.path);
      if (failed || !blob || blob.size !== record.bytes || await checksum(blob) !== record.sha256) return fail(409);
      return new Response(blob, {
        headers: { ...headers, "Content-Type": "application/octet-stream", "Content-Disposition": "attachment" },
      });
    }
    if (action !== "upload" || !Number.isInteger(revision) || revision < 1) return fail(400);
    const file = form.get("file");
    if (!(file instanceof File) || file.size > fileLimit || !file.size) return fail(413);
    if (!matchesType(new Uint8Array(await file.slice(0, 8).arrayBuffer()), file.type)) return fail(415);
    const details = {
      revision, validFrom: field("validFrom") || null, expiresOn: field("expiresOn") || null,
      reviewOn: field("reviewOn") || null, terms: field("terms"),
    };
    if (details.terms.length > 600) return fail(400);
    const check = await rpc("check_upload", details);
    if (check.error || check.data !== true) return fail(403);

    const versionId = crypto.randomUUID();
    const storage = createAdminSupabaseClient().storage.from("private-evidence");
    const digest = await checksum(file);
    const path = [org, id, auth.user.id, versionId, digest].join("/");
    const sent = await storage.upload(path, await file.arrayBuffer(), {
      contentType: file.type, cacheControl: "0", upsert: false,
    });
    if (sent.error) return fail(502);
    const result = await rpc("upload", { ...details, versionId, digest, driveId: field("driveId") || null });
    if (result.error) {
      // Only a confirmed transaction rejection is safe to remove. A network
      // timeout may follow a successful commit. Never delete a saved version.
      if (/^(P0001|42501|22...|23...)$/.test(result.error.code)) await storage.remove([path]);
      return fail(409);
    }
    return Response.json({ versionId }, { headers });
  } catch {
    return fail(400);
  }
}

if (import.meta.main) Deno.serve(withCorrelationId(handle));
