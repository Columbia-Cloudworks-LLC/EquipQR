import { env } from 'node:process';
import * as fc from 'fast-check';

function integerOption(name: string, fallback: number, min: number, max: number): number {
  const raw = env[name];
  if (raw === undefined) return fallback;
  const value = Number(raw);
  if (!/^-?\d+$/.test(raw) || !Number.isSafeInteger(value) || value < min || value > max) {
    throw new RangeError(name + ' must be an integer in [' + min + ', ' + max + ']');
  }
  return value;
}

const path = env.FC_PATH;
if (path !== undefined && (!/^\d+(?::\d+)*$/.test(path) || env.FC_SEED === undefined)) {
  throw new Error('Replay needs FC_SEED and the numeric FC_PATH from one failing property');
}

// Keep the generator and shrinker deterministic. Always return this promise to Vitest.
export function check<T>(arbitrary: fc.Arbitrary<T>, predicate: (value: T) => void | Promise<void>) {
  return fc.assert(fc.property(arbitrary, value => predicate(value)), {
    seed: integerOption('FC_SEED', 3421001, -2147483648, 2147483647),
    numRuns: integerOption('FC_NUM_RUNS', 128, 1, 10000),
    ...(path === undefined ? {} : { path }),
    endOnFailure: false,
  });
}
