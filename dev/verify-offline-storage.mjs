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
      export { OfflineQueueService, subscribeToQueueStorage } from './src/services/offlineQueueService';
      export { keys, get, set, del } from 'idb-keyval';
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
    // The second tab should learn about a write and a removal through native
    // storage events alone, including when the final item removes the key.
    await b.evaluate(() => {
      const api = globalThis.offlineTest;
      const queue = new api.OfflineQueueService('u1', 'shop');
      globalThis.pendingCounts = [];
      globalThis.stopWatching = api.subscribeToQueueStorage('u1', 'shop', () => {
        globalThis.pendingCounts.push(queue.getPendingCount());
      });
    });
    const change = await a.evaluate(() => {
      const queue = new globalThis.offlineTest.OfflineQueueService('u1', 'shop');
      return queue.enqueue({
        type: 'equipment_hours', userId: 'u1', organizationId: 'shop',
        payload: { equipmentId: 'unit', newHours: 125 },
      }).id;
    });
    await b.waitForFunction(() => globalThis.pendingCounts.includes(1));
    await a.evaluate(id => new globalThis.offlineTest.OfflineQueueService('u1', 'shop').remove(id), change);
    await b.waitForFunction(() => globalThis.pendingCounts.at(-1) === 0);
    await b.evaluate(() => globalThis.stopWatching());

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
    await a.evaluate(async () => {
      const api = globalThis.offlineTest;
      const old = 'equipqr:tq:u1:removed-v1-' + 'a'.repeat(64);
      await api.set(old, 'removed cache');
      await api.purgeRemovedOrganizationReads('u1', ['shop']);
      if (await api.get(old)) throw new Error('Removed organization cache survived');
      if (!await api.get('equipqr:tq:u1:shop-v1-' + 'a'.repeat(64))) throw new Error('Active cache removed');
    });
    const read = page => page.evaluate(async id => {
      const api = globalThis.offlineTest;
      const queue = new api.OfflineQueueService('u1', 'shop');
      const [file] = await api.loadOfflineImageFiles('u1', 'shop', [id]);
      return [queue.getAll()[0].payload.quantity, file.name, await file.text()];
    }, ref);
    const expected = [1.25, 'private.jpg', 'field photo'];
    assert.deepEqual(await read(b), expected);
    assert.deepEqual(await b.evaluate(() => globalThis.pendingCounts), [1, 0]);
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
      const key = 'equipqr:offline-key:v1:u1';
      const record = await api.get(key);
      const before = JSON.stringify(localStorage);
      await api.del(key);
      let missing = false;
      try { await api.activateOfflineAccount('u1'); } catch { missing = true; }
      if (!missing || await api.get(key) || JSON.stringify(localStorage) !== before) {
        throw new Error('Lost key replaced pending work');
      }
      await api.set(key, record);
      await api.activateOfflineAccount('u1');
      const setItem = Storage.prototype.setItem;
      try {
        Storage.prototype.setItem = () => { throw new DOMException('Full', 'QuotaExceededError'); };
        const queue = new api.OfflineQueueService('u1', 'shop');
        let blocked = false;
        try { queue.enqueue({ userId: 'u1', organizationId: 'shop',
          type: 'inventory_delete', payload: { itemId: 'item' } }); } catch { blocked = true; }
        if (!blocked || JSON.stringify(localStorage) !== before) throw new Error('Lost changes at quota');
      } finally {
        Storage.prototype.setItem = setItem;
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
