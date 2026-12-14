// Run with Node after installing the Playwright browsers. Uses synthetic data,
// a local secure context and real browser IndexedDB, with no server requests.
import assert from 'node:assert/strict';
import path from 'node:path';
import { chromium, firefox, webkit } from '@playwright/test';
import { build } from 'esbuild';

const { outputFiles } = await build({
  bundle: true,
  write: false,
  format: 'iife',
  globalName: 'offlineTest',
  alias: { '@': path.resolve('src') },
  define: { 'import.meta.env': '{"DEV":false}', 'process.env.NODE_ENV': '"production"' },
  stdin: {
    resolveDir: process.cwd(),
    contents: `
      export * from './src/lib/offlineAccount';
      export * from './src/lib/offlineKeys';
      export * from './src/lib/offlineCipher';
      export * from './src/services/offlineBlobStore';
      export { OfflineQueueService } from './src/services/offlineQueueService';
      export { keys, get, set } from 'idb-keyval';
    `,
  },
  plugins: [{
    name: 'no-network',
    setup(builder) {
      builder.onResolve({ filter: /integrations[/]supabase[/]client$/ }, () => ({
        path: 'client', namespace: 'test',
      }));
      builder.onLoad({ filter: /.*/, namespace: 'test' }, () => ({ contents: 'export const supabase = {};' }));
    },
  }],
});

for (const engine of [chromium, firefox, webkit]) {
  const browser = await engine.launch({
    executablePath: engine === webkit ? process.env.PLAYWRIGHT_WEBKIT_EXECUTABLE_PATH : undefined,
  });
  try {
    const context = await browser.newContext();
    await context.route('**/*', route => route.request().url() === 'http://localhost/'
      ? route.fulfill({ contentType: 'text/html', body: '<title>Offline test</title>' })
      : route.abort());
    const open = async () => {
      const page = await context.newPage();
      await page.goto('http://localhost/');
      await page.addScriptTag({ content: outputFiles[0].text });
      return page;
    };
    const [a, b] = await Promise.all([open(), open()]);
    await Promise.all([a, b].map(page => page.evaluate(() => globalThis.offlineTest.activateOfflineAccount('u1'))));
    const ref = await a.evaluate(async () => {
      const api = globalThis.offlineTest;
      const queue = new api.OfflineQueueService('u1', 'shop');
      const [id] = await api.stageOfflineImages('u1', 'shop', [
        new File(['field photo'], 'private.jpg', { type: 'image/jpeg' }),
      ]);
      queue.enqueue({
        type: 'work_order_labor', userId: 'u1', organizationId: 'shop',
        payload: { workOrderId: 'job', costId: 'cost', description: 'repair labor', quantity: 1.25, unitPriceCents: 10000 },
      });
      await api.set('equipqr:tq:u1:shop-v1-' + 'a'.repeat(64), 'test cache');
      const stored = await api.get('equipqr:offline-key:v1:u1');
      if (stored.wrappingKey.extractable !== false) throw new Error('Exportable wrapping key');
      const photo = await api.get('equipqr-offline-blob:u1:shop:' + id);
      if (photo.blob || photo.fileName || new TextDecoder().decode(photo.encrypted).includes('field photo')) {
        throw new Error('Plaintext photo');
      }
      if (JSON.stringify(localStorage).includes('repair labor')) throw new Error('Plaintext queue');
      return id;
    });
    const read = page => page.evaluate(async id => {
      const api = globalThis.offlineTest;
      const queue = new api.OfflineQueueService('u1', 'shop');
      const [file] = await api.loadOfflineImageFiles('u1', 'shop', [id]);
      return [queue.getAll()[0].payload.quantity, file.name, await file.text()];
    }, ref);
    const expected = [1.25, 'private.jpg', 'field photo'];
    assert.deepEqual(await read(b), expected);
    await a.close();
    await b.close();
    const restarted = await open();
    await restarted.evaluate(() => globalThis.offlineTest.activateOfflineAccount('u1'));
    assert.deepEqual(await read(restarted), expected);
    await restarted.evaluate(async id => {
      const api = globalThis.offlineTest;
      await api.activateOfflineAccount(null);
      if (api.hasOfflineKey('u1') || (await api.keys()).some(k => k.startsWith('equipqr:tq:u1:'))) {
        throw new Error('Sign-out retained an unlocked key or cached reads');
      }
      await api.activateOfflineAccount('u2');
      let denied = false;
      try { await api.loadOfflineImageFiles('u1', 'shop', [id]); } catch { denied = true; }
      if (!denied) throw new Error('Other account could read a staged image');
      await api.activateOfflineAccount('u1');
    }, ref);
    assert.deepEqual(await read(restarted), expected);
    const remaining = await restarted.evaluate(async () => {
      const api = globalThis.offlineTest;
      new api.OfflineQueueService('u1', 'shop').clear();
      await api.activateOfflineAccount(null);
      return (await api.keys()).filter(k => k.includes('u1'));
    });
    assert.deepEqual(remaining, []);
    console.log(engine.name(), 'passed two tabs, page restart, account switch, pending recovery and clean sign-out');
  } finally {
    await browser.close();
  }
}
