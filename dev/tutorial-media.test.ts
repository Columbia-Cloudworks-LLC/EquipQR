import { expect, it } from 'vitest';
import { GET, HEAD } from '../api/tutorial-media';

const path = 'https://example.test/tutorial-media/find-part.mp4';
const clip = (range: string) => GET(new Request(path, { headers: { range } }));

it('serves exactly the same MP4 on the local path and hosted rewrite', async () => {
  const full = await GET(new Request(path));
  const meta = await HEAD(new Request('https://example.test/api/tutorial-media?clip=find-part.mp4', { method: 'HEAD' }));
  expect(full.status).toBe(200);
  expect(meta.status).toBe(200);
  expect(meta.body).toBeNull();
  expect(meta.headers.get('content-type')).toBe('video/mp4');
  expect(meta.headers.get('accept-ranges')).toBe('bytes');
  const data = new Uint8Array(await full.arrayBuffer());
  const length = data.length;
  expect(meta.headers.get('content-length')).toBe(String(length));

  for (const [range, start, end] of [
    ['0-1', 0, 1], ['8-13', 8, 13], ['-16', length - 16, length - 1],
    [String(length - 3) + '-', length - 3, length - 1],
  ] as const) {
    const part = await clip('bytes=' + range);
    expect(part.status).toBe(206);
    expect(part.headers.get('content-range')).toBe('bytes ' + start + '-' + end + '/' + length);
    expect(new Uint8Array(await part.arrayBuffer())).toEqual(data.slice(start, end + 1));
  }
  expect((await clip('bytes=' + length + '-')).status).toBe(416);
  expect((await clip('bytes=12-1')).status).toBe(416);
  expect((await GET(new Request('https://example.test/tutorial-media/not-in-catalog.mp4'))).status).toBe(404);
});
