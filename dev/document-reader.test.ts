import { describe, expect, it } from 'vitest';
import { GET } from '../api/document-reader';

describe('on-demand document reader', () => {
  it.each([
    'pdf.min.mjs', 'pdf.worker.min.mjs', 'worker.min.js', 'eng.traineddata.gz',
    'tesseract-core-lstm.wasm.js', 'tesseract-core-simd-lstm.wasm.js', 'tesseract-core-relaxedsimd-lstm.wasm.js',
  ])('serves the same local %s resource through the asset rewrite', async (asset) => {
    const response = await GET(new Request('https://example.test/api/document-reader?asset=' + asset));
    expect(response.ok).toBe(true);
    expect(response.headers.get('Content-Type')).toContain(asset.endsWith('.gz') ? 'octet-stream' : 'javascript');
    const bytes = await response.arrayBuffer();
    expect(bytes.byteLength).toBeGreaterThan(0);
    expect(bytes.byteLength).toBeLessThan(4_500_000);
    const local = await GET(new Request('https://example.test/document-ocr/' + asset));
    expect((await local.arrayBuffer()).byteLength).toBe(bytes.byteLength);
  });

  it('serves only the named assets', async () => {
    const response = await GET(new Request('https://example.test/api/document-reader?asset=package.json'));
    expect(response.status).toBe(404);
  });
});
