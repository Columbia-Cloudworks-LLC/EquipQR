import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import catalog from '../docs/.vitepress/theme/walkthroughs.json' with { type: 'json' };

// These short silent tutorials are public. Resolve only published filenames,
// never a filesystem path supplied by the browser.
const files = new Map(Object.keys(catalog).map(id => [
  id + '.mp4', join('docs', 'public', 'walkthroughs', id, 'walkthrough.mp4'),
]));

export async function GET(request: Request) {
  const url = new URL(request.url);
  const name = url.pathname.startsWith('/tutorial-media/')
    ? url.pathname.slice('/tutorial-media/'.length)
    : url.searchParams.get('clip') ?? '';
  const file = files.get(name);
  if (!file) return new Response(null, { status: 404 });

  // Keep each video small enough for a single function response. Phones
  // commonly request the first two bytes, then seek using single ranges.
  const bytes = await readFile(file);
  const size = bytes.length;
  const headers = new Headers({
    'Content-Type': 'video/mp4',
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'public, max-age=300, s-maxage=3600',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'X-Content-Type-Options': 'nosniff',
  });
  const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('range') ?? '');
  let start = 0;
  let end = size - 1;
  if (range && (range[1] || range[2])) {
    start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
    if (range[1] && range[2]) end = Math.min(end, Number(range[2]));
    if (start > end) {
      return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + size } });
    }
    headers.set('Content-Range', 'bytes ' + start + '-' + end + '/' + size);
  }
  headers.set('Content-Length', String(end - start + 1));
  return new Response(request.method === 'HEAD' ? null : new Uint8Array(bytes.subarray(start, end + 1)), {
    status: headers.has('Content-Range') ? 206 : 200,
    headers,
  });
}

export const HEAD = GET;
