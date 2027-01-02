import { relative, sep } from 'node:path';
import durations from './shard-durations.json';

interface Spec {
  moduleId: string;
  project: { name: string };
}

// All runners use the same reviewed snapshot. Runner-local caches or live API
// lookups could cause one shard to omit a file that another already assigned.
const assertionMs = new Map(Object.entries(durations));

/** Longest processing time first. Each file stays in its original Vitest project. */
export function balanceShards<T extends Spec>(
  files: T[],
  root: string,
  count: number,
  weights: ReadonlyMap<string, number> = assertionMs,
): T[][] {
  const ranked = files.map((file) => {
    const name = relative(root, file.moduleId).split(sep).join('/');
    const project = file.project.name;
    // Include the typical cost of starting a fresh jsdom or Node environment
    // and importing the module, even for brand new files with no history.
    const overhead = project === 'component' ? 1100 : 150;
    return { file, key: project + ':' + name, cost: overhead + (weights.get(name) ?? 0) };
  });
  ranked.sort((a, b) => b.cost - a.cost || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));

  const shards = Array.from({ length: count }, () => ({ load: 0, files: new Array<T>() }));
  for (const { file, cost } of ranked) {
    const lightest = shards.reduce((a, b) => a.load <= b.load ? a : b);
    lightest.files.push(file);
    lightest.load += cost;
  }
  return shards.map((shard) => shard.files);
}
