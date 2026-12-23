/** Limit decoded bytes even for streaming requests without Content-Length. */
export async function readBoundedBody(request: Request | Response, limit: number): Promise<string> {
  if (Number(request.headers.get("content-length")) > limit) throw new RangeError("Body too large");
  const reader = request.body?.getReader();
  if (!reader) throw new TypeError("Missing body");
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  let size = 0;
  let text = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return text + decoder.decode();
      size += value.byteLength;
      if (size > limit) throw new RangeError("Body too large");
      text += decoder.decode(value, { stream: true });
    }
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error;
  } finally {
    reader.releaseLock();
  }
}
