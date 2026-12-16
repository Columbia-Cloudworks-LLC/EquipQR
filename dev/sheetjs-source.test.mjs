import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

// The npm registry stops before the fixes in 0.19.3 and 0.20.2. OSV also
// flags the patched CDN build (CVE-2023-30533 and CVE-2024-22363).
// Review the source and integrity together when updating this dependency.
it('locks SheetJS to the reviewed upstream tarball without a second copy', () => {
  const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  const lock = JSON.parse(readFileSync(new URL('../package-lock.json', import.meta.url), 'utf8'));
  const source = 'https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz';
  expect(manifest.dependencies.xlsx).toBe(source);
  const copies = Object.entries(lock.packages)
    .filter(([path, pkg]) => path.endsWith('/xlsx') || pkg.name === 'xlsx')
    .map(([, pkg]) => pkg);
  expect(copies).toHaveLength(1);
  expect(copies[0]).toMatchObject({
    version: '0.20.3',
    resolved: source,
    integrity: 'sha512-oLDq3jw7AcLqKWH2AhCpVTZl8mf6X2YReP+Neh0SJUzV/BdZYjth94tG5toiMB1PPrYtxOCfaoUCkvtuH+3AJA==',
  });
});
