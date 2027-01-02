import { test, expect } from '../user/fixtures/equipqr-test';
import { evidencePause, evidenceScreenshot } from './shared/evidence-helpers';

test('trace a serial across a supplier manifest and Part Lookup @pr-evidence', async ({
  gotoDashboard,
  page,
}) => {
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const field = (name: string) => page.getByLabel(name, { exact: true });
  const suffix = String(Date.now()).slice(-7);
  const serial = 'MTR-' + suffix;
  const sku = 'DRV-' + suffix;
  await gotoDashboard('/dashboard/inventory/receiving');
  await button('New receipt').click();
  await field('Receipt name').fill('Drive motors ' + suffix);
  await button('Create receipt').click();
  const bin = 'R-' + suffix;
  await field('Bin code').fill(bin);
  await button('Register bin').click();
  await expect(page.getByRole('status').filter({ hasText: /Saved at/ })).toBeVisible();
  await button('Manifest').click();
  await field('Manifest').fill(
    [
      'source,tag,bin,sku,name,quantity,condition,serial',
      ['C1', 'M1-' + suffix, bin, sku, 'Drive motor', 1, 'sealed', serial].join(','),
      ['C2', 'M2-' + suffix, bin, sku, 'Drive motor', 1, 'sealed', serial].join(','),
    ].join('\n')
  );
  const scanner = field('Scan number and press Enter');
  await scanner.fill('000331');
  await scanner.press('Enter');
  await expect(field('barcode row 3')).toHaveValue('000331');
  await evidenceScreenshot(page, '01-scan-loose-finds', { target: scanner });
  await evidencePause(page, 700);
  await button('Undo last entry').click();
  const duplicate = page.getByText('Duplicate serial number', { exact: true });
  await expect(duplicate).toBeVisible();
  await evidenceScreenshot(page, '02-review-serial', { target: duplicate });
  await evidencePause(page, 700);
  await button('Import 1 ready row').click();
  await expect(page.getByText(/1 received · 1 need review/)).toBeVisible();
  await expect(page.getByText('Draft saved')).toBeVisible();
  await gotoDashboard('/dashboard/part-lookup');
  await page.getByPlaceholder(/Enter part number/i).fill(serial);
  const lot = page.getByRole('link', { name: new RegExp('Exact serial ' + serial) });
  await expect(lot).toContainText('M1-' + suffix);
  await evidenceScreenshot(page, '03-find-original-lot', { target: lot });
  await evidencePause(page, 900);
});
