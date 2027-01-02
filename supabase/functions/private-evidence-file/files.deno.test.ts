import { assertEquals } from "jsr:@std/assert@1";
import { checksum, fileLimit, matchesType } from "./files.ts";

Deno.test("private files check bytes against a fixed content type allowlist", () => {
  const pdf = new TextEncoder().encode("%PDF-1.7");
  assertEquals(matchesType(pdf, "application/pdf"), true);
  assertEquals(matchesType(pdf, "image/png"), false);
  assertEquals(matchesType(pdf, "text/html"), false);
  assertEquals(matchesType(pdf, "constructor"), false);
  assertEquals(matchesType(new Uint8Array([255, 216, 255]), "image/jpeg"), true);
  assertEquals(matchesType(new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), "image/png"), true);
  const tooBig = new Uint8Array(fileLimit + 1);
  tooBig.set(pdf);
  assertEquals(matchesType(tooBig, "application/pdf"), false);
});

Deno.test("a saved file has a stable digest independent of the file name", async () => {
  const a = await checksum(new File(["%PDF-example"], "a.pdf"));
  assertEquals(a.length, 64);
  assertEquals(a, await checksum(new File(["%PDF-example"], "b.pdf")));
  assertEquals(a === await checksum(new File(["%PDF-updated"], "a.pdf")), false);
});
