import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

it('keeps SheetJS out of the dependency graph and pins the same reviewed writer on both runtimes', () => {
  const manifest = JSON.parse(read('package.json'));
  const lock = JSON.parse(read('package-lock.json'));
  const version = '4.1.21';
  const packages = Object.entries(lock.packages);
  expect(manifest.dependencies).not.toHaveProperty('xlsx');
  expect(packages.filter(([path, pkg]) =>
    path.endsWith('/xlsx') || pkg.name === 'xlsx' || pkg.resolved?.includes('cdn.sheetjs.com/'),
  )).toEqual([]);
  expect(manifest.dependencies['write-excel-file']).toBe(version);
  const writers = packages.filter(([path, pkg]) =>
    path.endsWith('/write-excel-file') || pkg.name === 'write-excel-file',
  );
  expect(writers).toEqual([['node_modules/write-excel-file', expect.objectContaining({
    version,
    resolved: `https://registry.npmjs.org/write-excel-file/-/write-excel-file-${version}.tgz`,
    integrity: 'sha512-EEuv771yMAMnYAXlxwvD4iZQCStahLnyYc7cu2KG/r8iY8Vd6G8zSRmNK1Mmv00h9QP4bBtsHZZ8Sv0bQw6+ww==',
  })]]);
  const directory = 'supabase/functions/export-work-orders-excel';
  const workbook = read(`${directory}/workbook.ts`);
  expect(workbook).toContain(`npm:write-excel-file@${version}/universal-single-thread`);
  expect(workbook + read(`${directory}/index.ts`)).not.toContain('cdn.sheetjs.com');
});
