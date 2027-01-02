import { test, expect } from '../user/fixtures/equipqr-test';
import { pinContextToApex } from '../user/shared/auth-helpers';
import { evidencePause, evidenceScreenshot } from './shared/evidence-helpers';

test('shop defaults and personal scan privacy @pr-evidence', async ({
  page, context, gotoDashboard, assertHealthyShell,
}) => {
  await pinContextToApex(context);
  await gotoDashboard('/organization');
  await expect(page.getByRole('heading', { name: 'Shop defaults' })).toBeVisible();
  await expect(page.getByText('Checking requests…')).toHaveCount(0);
  await assertHealthyShell();
  await evidencePause(page, 800);
  await evidenceScreenshot(page, '01-shop-overview');
  await page.getByRole('button', { name: 'Use light settings theme' }).click();
  await page.getByRole('button', { name: 'Search settings' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('combobox').fill('gps');
  await expect(dialog.getByRole('option', { name: 'Personal privacy' })).toBeVisible();
  await expect(dialog.getByRole('option', { name: 'QR scan location' })).toBeVisible();
  await expect(dialog.getByRole('option')).toHaveCount(2);
  await evidencePause(page, 700);
  await evidenceScreenshot(page, '02-search-across-scopes');
  await dialog.getByRole('option', { name: 'Personal privacy' }).click();
  await expect(page.getByRole('switch', { name: /disable gps/i })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Submit Privacy Request' })).toHaveAttribute('href', '/privacy-request');
  await assertHealthyShell();
  await evidencePause(page, 700);
  await evidenceScreenshot(page, '03-personal-privacy');
  await evidencePause(page, 600);
});
