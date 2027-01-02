import { createAdminSupabaseClient } from "./supabase-clients.ts";
import { getGoogleWorkspaceAccessToken, GOOGLE_SCOPES, hasScope } from "./google-workspace-token.ts";
import { checksum, fileLimit, matchesType } from "../private-evidence-file/files.ts";

const base = "https://www.googleapis.com/drive/v3/files";
const folderMime = "application/vnd.google-apps.folder";
const fields = "id,name,mimeType,parents,trashed,size,sha256Checksum,capabilities(canDownload)";
const manualLimit = 25 * 1024 * 1024;
const types = new Set(["application/pdf", "image/jpeg", "image/png"]);
const validId = /^[A-Za-z0-9_-]{10,200}$/;
type Client = ReturnType<typeof createAdminSupabaseClient>;
type FileInfo = {
  id: string; name: string; mimeType: string; parents?: string[]; trashed?: boolean; size?: string;
  sha256Checksum?: string; capabilities?: { canDownload?: boolean };
};
type Folder = { id: string; path: string; page?: string };
type Task = { folder: string; recursive: boolean; lease: string; cursor: Folder[] | null };
type Item = { id: string; name: string; path: string; parent: string; hash: string; size: number; mime: string };

export async function worker<T>(db: Client, org: string | null, action: string, params: object, manuals = false): Promise<T> {
  const { data, error } = await db.rpc(manuals ? "manual_drive_worker" : "private_drive_worker", { p_action: action, p_org: org, p_params: params });
  if (error) throw new Error("Inbox unavailable");
  return data;
}

export async function driveToken(db: Client, org: string) {
  const token = await getGoogleWorkspaceAccessToken(db, org);
  if (!hasScope(token.scopes, GOOGLE_SCOPES.DRIVE_READONLY)) throw new Error("Drive permission required");
  return token.accessToken;
}

function fileUrl(id: string) {
  if (!validId.test(id)) throw new Error("Invalid file");
  return base + "/" + id;
}

async function get(token: string, url: string, params: Record<string, string>) {
  const response = await fetch(url + "?" + new URLSearchParams({ supportsAllDrives: "true", ...params }), {
    headers: { Authorization: "Bearer " + token }, signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error("Drive unavailable");
  return response;
}

async function metadata(token: string, id: string): Promise<FileInfo> {
  const item: FileInfo = await (await get(token, fileUrl(id), { fields })).json();
  if (item.id !== id || item.trashed) throw new Error("Missing file");
  return item;
}

export async function folderInfo(token: string, id: string) {
  const folder = await metadata(token, id);
  if (folder.mimeType !== folderMime) throw new Error("Choose a folder");
  return folder;
}

// Hold partial pages outside the live list until all folders are enumerated.
// Only IDs from the approved root or Drive's own child listings enter the queue.
export async function scanBatch(token: string, task: Task, pages = 8, manuals = false) {
  const queue = task.cursor?.slice() ?? [{ id: task.folder, path: "" }];
  const batch: Item[] = [];
  const deadline = Date.now() + 20000;
  while (queue.length && pages-- > 0 && Date.now() < deadline) {
    const parent = queue[0];
    if (!validId.test(parent.id)) throw new Error("Invalid folder");
    const response = await get(token, base, {
      q: "'" + parent.id + "' in parents and trashed=false", includeItemsFromAllDrives: "true",
      fields: "incompleteSearch,nextPageToken,files(" + fields + ")", pageSize: "100",
      ...(parent.page ? { pageToken: parent.page } : {}),
    });
    const page: { incompleteSearch?: boolean; files: FileInfo[]; nextPageToken?: string } = await response.json();
    if (page.incompleteSearch) throw new Error("Incomplete search");
    for (const f of page.files) {
      if (!validId.test(f.id) || f.trashed || !f.parents?.includes(parent.id)) continue;
      if (f.mimeType === folderMime && task.recursive) {
        queue.push({ id: f.id, path: (parent.path + f.name + "/").slice(-750) });
      } else if ((manuals ? f.mimeType === "application/pdf" : types.has(f.mimeType)) && f.capabilities?.canDownload && Number(f.size) > 0 &&
        Number(f.size) <= (manuals ? manualLimit : fileLimit) && f.sha256Checksum) {
        batch.push({ id: f.id, parent: parent.id, path: parent.path, name: f.name.slice(0, 255),
          mime: f.mimeType, size: Number(f.size), hash: f.sha256Checksum });
      }
    }
    if (page.nextPageToken) queue[0] = { ...parent, page: page.nextPageToken };
    else queue.shift();
  }
  return { batch, ...(queue.length ? { cursor: queue } : {}) };
}

export async function scan(db: Client, org: string, manuals = false) {
  const task = await worker<Task | null>(db, org, "claim", {}, manuals);
  if (!task) return false;
  try {
    const token = await driveToken(db, org);
    await folderInfo(token, task.folder);
    const page = await scanBatch(token, task, 8, manuals);
    return await worker<boolean>(db, org, "commit", { ...page, lease: task.lease }, manuals);
  } catch {
    await worker(db, org, "failure", { lease: task.lease }, manuals);
    throw new Error("Scan failed");
  }
}

// A previously indexed file may have moved. Recheck ancestry and exact
// contents before returning bytes to an authorized office user.
export async function readItem(token: string, item: Item & Pick<Task, "folder" | "recursive">, manuals = false) {
  const limit = manuals ? manualLimit : fileLimit;
  if (manuals && item.mime !== "application/pdf") throw new Error("Choose a PDF");
  let f = await metadata(token, item.id);
  if (!f.capabilities?.canDownload || f.sha256Checksum !== item.hash || f.mimeType !== item.mime ||
    !types.has(f.mimeType) || Number(f.size) !== item.size || item.size > limit) throw new Error("Changed");
  for (let depth = 0; !f.parents?.includes(item.folder); depth++) {
    if (!item.recursive || !f.parents?.[0] || depth >= 100) throw new Error("Outside inbox");
    f = await folderInfo(token, f.parents[0]);
  }
  await folderInfo(token, item.folder);
  const response = await get(token, fileUrl(item.id), { alt: "media" });
  if (Number(response.headers.get("content-length")) > limit) throw new Error("Too large");
  const blob = await response.blob();
  if (blob.size !== item.size || !matchesType(new Uint8Array(await blob.slice(0, 8).arrayBuffer()), item.mime) ||
    await checksum(blob) !== item.hash) throw new Error("Refresh required");
  return blob;
}
export type DownloadItem = Parameters<typeof readItem>[1];
