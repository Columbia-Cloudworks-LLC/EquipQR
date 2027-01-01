import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import catalog from '../docs/.vitepress/theme/walkthroughs.json';

const articles = 'docs/product/how-to';
const walkthroughs = 'docs/public/walkthroughs';

it('gives each how-to task a tutorial and keeps all chapter links and media together', () => {
  const tasks = readdirSync(articles, { recursive: true, encoding: 'utf8' })
    .map(file => file.replaceAll('\\', '/'))
    .filter(file => file.endsWith('.md') && !file.endsWith('index.md'))
    .map(file => file.slice(0, -3));
  const published = new Set(Object.values(catalog).map(guide => guide.article));
  expect(tasks.filter(task => !published.has(task))).toEqual([]);

  for (const [id, guide] of Object.entries(catalog)) {
    const article = guide.article.endsWith('/') ? guide.article + 'index.md' : guide.article + '.md';
    expect(readFileSync(join(articles, article), 'utf8'), article).toContain('="' + id + '"');
    expect(guide.steps.length, id).toBeGreaterThan(0);
    expect(guide.seconds, id).toBeGreaterThan(0);
    const folder = join(walkthroughs, id);
    expect(existsSync(join(folder, '01.png')), id).toBe(true);
    const size = statSync(join(folder, 'walkthrough.mp4')).size;
    expect(size, id).toBeGreaterThan(0);
    expect(size, id).toBeLessThan(4 * 1024 * 1024);
  }
});

it('keeps every video in the product docs available, including cross-links and mobile versions', () => {
  const root = 'docs/product';
  const missing = new Set<string>();
  for (const path of readdirSync(root, { recursive: true, encoding: 'utf8' })) {
    if (!path.endsWith('.md')) continue;
    const page = readFileSync(join(root, path), 'utf8');
    for (const [player] of page.matchAll(/<GuidePlayer\s+[^>]*>/g)) {
      for (const [, clip] of player.matchAll(/(?:guide|mobile)="([^"]+)"/g)) {
        if (!Object.hasOwn(catalog, clip)) missing.add(path + ' / ' + clip);
      }
    }
  }
  expect([...missing]).toEqual([]);
});
