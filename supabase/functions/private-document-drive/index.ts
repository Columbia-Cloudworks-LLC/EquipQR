import { authorizeOrgOperation } from "../_shared/org-authority.ts";
import { requireUserPost } from "../_shared/user-request.ts";
import { handleCorsPreflightIfNeeded, withCorrelationId } from "../_shared/supabase-clients.ts";
import { getCorsHeaders } from "../_shared/cors.ts";
import { type DownloadItem, driveToken, folderInfo, readItem, scan, worker } from "../_shared/private-drive.ts";

export async function handle(req: Request) {
  const preflight = handleCorsPreflightIfNeeded(req);
  if (preflight) return preflight;

  const auth = await requireUserPost(req);
  if (auth instanceof Response) return auth;
  const headers = { ...getCorsHeaders(req), "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
  const fail = (status: number) => Response.json({ error: "Check the folder and Workspace permissions." }, { status, headers });
  try {
    const { org, action, folder, automatic, recursive, id, collection } = await req.json();
    if (collection !== undefined && collection !== "manuals") return fail(400);
    const manuals = collection === "manuals";
    const access = await authorizeOrgOperation(auth, org, "list-drive");
    if (!access) return fail(403);
    const db = access.adminClient;
    if (action === "connect") {
      // An admin cannot use another person's Workspace grant to share their files.
      const actor = auth.user.id;
      const credential = await worker<string>(db, org, "authorize", { actor }, manuals);
      const info = await folderInfo(await driveToken(db, org), folder);
      await worker(db, org, "connect", { actor, credential, folder: info.id, name: info.name,
        automatic: automatic === true, recursive: recursive === true }, manuals);
    } else if (action === "download") {
      const item = await worker<DownloadItem | null>(db, org, "file", { id }, manuals);
      if (!item) return fail(403);
      const blob = await readItem(await driveToken(db, org), item, manuals);
      const current = await worker<DownloadItem | null>(db, org, "file", { id }, manuals);
      if (!current || current.folder !== item.folder || current.hash !== item.hash) return fail(409);
      return new Response(blob, { headers: { ...headers, "Content-Type": "application/octet-stream",
        "Content-Disposition": "attachment" } });
    } else if (action !== "scan") return fail(400);
    return Response.json({ started: await scan(db, org, manuals) }, { headers });
  } catch {
    return fail(409);
  }
}

if (import.meta.main) Deno.serve(withCorrelationId(handle));
