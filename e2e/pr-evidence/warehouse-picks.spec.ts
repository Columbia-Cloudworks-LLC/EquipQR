import { test, expect } from '../user/fixtures/equipqr-test';
import { evidencePause, evidenceScreenshot } from './shared/evidence-helpers';

test('reconcile repeated loose parts without losing the barcode @pr-evidence', async ({
  page,
  gotoDashboard,
}) => {
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const field = (name: string) => page.getByLabel(name, { exact: true });
  const code = '000' + String(Date.now()).slice(-9);
  const bin = 'R-' + code.slice(-6);
  await gotoDashboard('/dashboard/inventory/receiving');
  await button('New receipt').click();
  await field('Receipt name').fill('Loose bearings · ' + bin);
  await button('Create receipt').click();
  await field('Bin code').fill(bin);
  await button('Register bin').click();
  await expect(page.getByRole('status').filter({ hasText: /Saved at/ })).toBeVisible();
  await button('Manifest').click();
  await field('Bin default').selectOption(bin);
  const scanner = field('Scan number and press Enter');
  for (let i = 0; i < 3; i++) {
    await scanner.fill(code);
    await scanner.press('Enter');
  }
  const confirm = button('Confirm separate lots');
  await expect(confirm).toBeVisible();
  await expect(button('Import 3 ready rows')).toHaveCount(0);
  await evidenceScreenshot(page, '01-check-repeat-scans', { target: confirm });
  await evidencePause(page, 800);
  await confirm.click();
  const post = button('Import 3 ready rows');
  await expect(post).toBeEnabled();
  await evidenceScreenshot(page, '02-reviewed-lots', { target: post });
  await evidencePause(page, 800);
  await post.click();
  await expect(page.getByText(/3 received · 0 need review/)).toBeVisible();
  await expect(page.getByText('Draft saved')).toBeVisible();
  await gotoDashboard('/dashboard/part-lookup');
  await page.getByPlaceholder(/Enter part number/i).fill(code);
  const results = page.getByRole('link', { name: new RegExp(code + ' · Unidentified') });
  await expect(results).toHaveCount(3);
  await expect(results.first()).toContainText('1 hold ea');
  await evidenceScreenshot(page, '03-receipt-links', { target: results.first() });
  await evidencePause(page, 1200);
});
