import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { balanceShards } from './weighted-shards';

const root = process.cwd();
const spec = (name: string, project = 'component') => ({
  moduleId: join(root, name),
  project: { name: project },
});

describe('weighted Vitest shards', () => {
  it('assigns new files and overlapping project paths exactly once regardless of discovery order', () => {
    const files = [spec('shared.ts'), spec('shared.ts', 'unit'), spec('z.ts'), spec('a.ts'), spec('b.ts')];
    const shards = balanceShards(files, root, 4);
    expect(balanceShards([...files].reverse(), root, 4)).toEqual(shards);
    expect(shards.flat()).toHaveLength(files.length);
    expect(new Set(shards.flat())).toEqual(new Set(files));
    expect(files[0].moduleId).toBe(join(root, 'shared.ts'));
  });

  it('balances environment setup costs instead of equally dividing the number of files', () => {
    const files = [spec('a.tsx'), spec('b.tsx'), spec('c.tsx'),
      ...Array.from({ length: 7 }, (_, i) => spec(i + '.ts', 'unit'))];
    const shards = balanceShards(files, root, 2);
    expect(shards.map((shard) => shard.length).sort()).toEqual([2, 8]);
  });

  it('isolates a costly historical file from a batch of short files', () => {
    const heavy = spec('nested/slow.test.tsx');
    const weights = new Map([['nested/slow.test.tsx', 10000]]);
    const files = [spec('short.tsx'), spec('shorter.tsx'), heavy, spec('new.tsx')];
    expect(balanceShards(files, root, 2, weights)[0]).toEqual([heavy]);
  });

  it('keeps all shards addressable when there are fewer files than jobs', () => {
    const file = spec('new.ts');
    expect(balanceShards([file], root, 3)).toEqual([[file], [], []]);
    expect(balanceShards([], root, 2)).toEqual([[], []]);
  });
});
