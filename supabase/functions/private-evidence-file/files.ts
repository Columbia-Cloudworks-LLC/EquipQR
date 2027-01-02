export const fileLimit = 10 * 1024 * 1024;

export function matchesType(bytes: Uint8Array, type: string): boolean {
  const signatures: Record<string, number[]> = {
    "application/pdf": [37, 80, 68, 70, 45],
    "image/png": [137, 80, 78, 71, 13, 10, 26, 10],
    "image/jpeg": [255, 216, 255],
  };
  return Object.hasOwn(signatures, type) && bytes.length <= fileLimit &&
    signatures[type].every((value, i) => bytes[i] === value);
}

export async function checksum(file: Blob) {
  const hash = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join("");
}
