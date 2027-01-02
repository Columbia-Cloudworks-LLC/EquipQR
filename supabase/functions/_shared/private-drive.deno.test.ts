import { assertEquals, assertRejects } from "jsr:@std/assert";
import { readItem, scanBatch } from "./private-drive.ts";
import { checksum } from "../private-evidence-file/files.ts";

const folder = "folder-abcdefgh";
const nested = "subfolder-abcdefgh";
const task = { folder, recursive: true, cursor: null, lease: "scan" };
const file = { id: "document-abcdefgh", name: "title.pdf", mimeType: "application/pdf", size: "6",
  sha256Checksum: "sha", capabilities: { canDownload: true }, parents: [folder] };

async function simulate(replies: Response[], test: () => Promise<void>) {
  const old = globalThis.fetch;
  globalThis.fetch = (request, init) => {
    assertEquals(String(request).startsWith("https://www.googleapis.com/drive/v3/files"), true);
    assertEquals(init?.method ?? "GET", "GET");
    const response = replies.shift();
    if (!response) throw new Error("Unexpected request");
    return Promise.resolve(response);
  };
  try { await test(); assertEquals(replies.length, 0); } finally { globalThis.fetch = old; }
}

Deno.test("folder pages resume across batches and skip inaccessible files, oversized files and shortcuts", async () => {
  const pages = [
    { nextPageToken: "page-2", files: [file, { ...file, id: nested, name:"CAT 320", mimeType:"application/vnd.google-apps.folder" }] },
    { files: [{ ...file, size: "99999999" }, { ...file, capabilities: {} }, { ...file, mimeType:"application/vnd.google-apps.shortcut" }] },
    { files: [{ ...file, id:"other-document", parents:[nested] }] },
  ];
  await simulate(pages.map(p => Response.json(p)), async () => {
    const first = await scanBatch("fixture",task,1);
    assertEquals(first.batch.length,1);
    assertEquals(first.cursor?.[0].page,"page-2");
    const next = await scanBatch("fixture",{ ...task,cursor:first.cursor ?? null });
    assertEquals(next.batch.map(i => i.path),["CAT 320/"]);
    assertEquals(next.cursor,undefined);
  });
});
Deno.test("manual top-level scan does not descend or accept a partial search", async () => {
  await simulate([Response.json({files:[{...file,id:nested,mimeType:"application/vnd.google-apps.folder"}]}),
    Response.json({incompleteSearch:true,files:[]})],async () => {
    assertEquals((await scanBatch("fixture",{...task,recursive:false})).batch.length,0);
    await assertRejects(() => scanBatch("fixture",task));
  });
});
Deno.test("a moved or replaced file cannot be retrieved from an old listing", async () => {
  const item = { ...task,id:file.id,parent:folder,path:"",name:file.name,mime:file.mimeType,size:6,hash:"sha" };
  await simulate([Response.json({...file,parents:[nested]}),Response.json({...file,sha256Checksum:"changed"})],async () => {
    await assertRejects(() => readItem("fixture",{ ...item,recursive:false }));
    await assertRejects(() => readItem("fixture",item));
  });
  const blob = new Blob(["%PDF-x"]);
  const hash = await checksum(blob);
  await simulate([Response.json({...file,sha256Checksum:hash}),Response.json({id:folder,mimeType:"application/vnd.google-apps.folder"}),
    new Response(blob)],async () => assertEquals((await readItem("fixture",{...item,hash})).size,6));
});

Deno.test("manual scans accept PDFs through 25 MB without widening private document limits", async () => {
  const large = { ...file, size: String(25 * 1024 * 1024) };
  const page = { files: [large, { ...large, size: String(Number(large.size) + 1) },
    { ...file, id: "picture-abcdefgh", mimeType: "image/png" }] };
  await simulate([Response.json(page), Response.json(page)], async () => {
    const manuals = await scanBatch("fixture", task, 1, true);
    assertEquals(manuals.batch.map(f => f.id), [file.id]);
    const office = await scanBatch("fixture", task);
    assertEquals(office.batch.map(f => f.id), ["picture-abcdefgh"]);
  });
});
