import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';

// Only static, lockfile-pinned reader resources. This endpoint never receives
// the user's files, Drive credentials, extracted text or filing information.
const require = createRequire(import.meta.url);
const english: { langPath: string } = require('@tesseract.js-data/eng');
const files = new Map<string,string>([
  ['pdf.min.mjs','pdfjs-dist/build/pdf.min.mjs'],
  ['pdf.worker.min.mjs','pdfjs-dist/build/pdf.worker.min.mjs'],
  ['worker.min.js','tesseract.js/dist/worker.min.js'],
  ['eng.traineddata.gz',path.resolve(english.langPath,'..','4.0.0_best_int','eng.traineddata.gz')],
  ...['','-simd','-relaxedsimd'].map((variant): [string,string] => {
    const name = 'tesseract-core' + variant + '-lstm.wasm.js';
    return [name,'tesseract.js-core/' + name];
  }),
]);

export async function GET(request: Request) {
  const url = new URL(request.url);
  const name = url.pathname.startsWith('/document-ocr/') ?
    url.pathname.slice('/document-ocr/'.length) : url.searchParams.get('asset') ?? '';
  const file = files.get(name);
  if (!file) return new Response(null, { status: 404 });
  const bytes = await readFile(path.resolve('node_modules',file));
  return new Response(new Uint8Array(bytes), {
    headers: {
      'Content-Type': name.endsWith('.gz') ? 'application/octet-stream' : 'text/javascript; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
      'Cross-Origin-Resource-Policy': 'same-origin',
      'Cache-Control': 'public, max-age=3600, s-maxage=86400',
    },
  });
}
