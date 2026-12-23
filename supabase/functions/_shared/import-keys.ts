/** Shared by the file reader and the Edge JSON boundary. */
export function uniqueImportKeys(keys: string[]): boolean {
  if (!keys.length || keys.length > 128) return false;
  const seen = new Set<string>();
  for (const key of keys) {
    const normal = key.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
    if (!normal || key.length > 128 || ["proto", "prototype", "constructor"].includes(normal) ||
        seen.has(normal) || Array.from(key).some(c => c.charCodeAt(0) < 32)) return false;
    seen.add(normal);
  }
  return true;
}
