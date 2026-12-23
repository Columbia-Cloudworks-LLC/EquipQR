import { test, expect } from '../fixtures/equipqr-test';
import { authStatePath } from '../shared/seed-data';
import { pinContextToApex } from '../shared/auth-helpers';

test.describe('Settings boundaries @full', () => {
  test.beforeEach(async ({ context }) => pinContextToApex(context));

  test('reviewing GPS and cancelling leaves the shop setting intact', async ({ page, gotoDashboard }) => {
    await gotoDashboard('/organization#gps');
    const toggle = page.getByRole('switch', { name: /QR scan location collection/i });
    await expect(toggle).toBeVisible();
    const before = await toggle.isChecked();
    await toggle.click();
    await expect(page.getByRole('alertdialog')).toContainText('Apex Construction');
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(toggle).toBeChecked({ checked: before });
  });

  test('keeps an unsaved profile when navigation is cancelled', async ({ page, gotoDashboard }) => {
    await gotoDashboard('/organization#edit');
    const name = page.getByLabel('Organization Name');
    await name.fill('Unsaved shop name');
    page.once('dialog', dialog => dialog.dismiss());
    await page.getByRole('main').getByRole('link', { name: 'Overview', exact: true }).click();
    await expect(name).toHaveValue('Unsaved shop name');
    page.once('dialog', dialog => dialog.accept());
    await page.getByRole('main').getByRole('link', { name: 'Overview', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Shop defaults' })).toBeVisible();
  });

  test('keeps both phone menus and a working security deep link', async ({ page, gotoDashboard }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await gotoDashboard('/settings#security');
    await expect(page.getByRole('heading', { name: 'Sign-in & security' })).toBeVisible();
    await page.getByRole('button', { name: 'Open navigation menu' }).click();
    await expect(page.getByRole('link', { name: 'Dashboard', exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Open settings menu' }).click();
    await page.getByRole('link', { name: 'Personal privacy' }).click();
    await expect(page.getByRole('switch', { name: /disable gps/i })).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test.describe('organization switching', () => {
    test.use({ storageState: authStatePath('multiOrg') });
    test('retains the current membership boundary when switching shops', async ({ page, gotoDashboard }) => {
      await gotoDashboard('/settings');
      const nav = page.getByRole('navigation', { name: 'Main navigation' });
      await expect(nav.getByRole('link', { name: 'My access' })).toBeVisible();
      await nav.getByRole('button', { name: /Apex Construction/i }).click();
      await page.getByRole('menuitem', { name: /Industrial Rentals/i }).click();
      await expect(page.getByRole('heading', { name: 'My access' })).toBeVisible();
      await expect(nav.getByRole('button', { name: /Industrial Rentals/i })).toBeVisible();
      await expect(nav.getByRole('link', { name: 'Integrations' })).toHaveCount(0);
    });
  });

  test.describe('admin', () => {
    test.use({ storageState: authStatePath('admin') });
    test('keeps imports and privacy management but rejects owner grants', async ({ page, gotoDashboard }) => {
      await gotoDashboard('/organization#data');
      await expect(page.getByRole('link', { name: /Privacy requests/i })).toBeVisible();
      await expect(page.getByRole('link', { name: 'My access' })).toBeVisible();
      await expect(page.getByRole('link', { name: 'Support access' })).toHaveCount(0);
      for (const section of ['support', 'ownership']) {
        await gotoDashboard('/organization#' + section);
        await expect(page.getByText('Owner Access Required')).toBeVisible();
        await expect(page.getByText('Transfer Ownership')).toHaveCount(0);
      }
      await expect(page.getByTestId('support-access-card')).toHaveCount(0);
    });
  });

  test.describe('technician', () => {
    test.use({ storageState: authStatePath('technician') });
    test('cannot discover or open admin screens by URL', async ({ page, gotoDashboard }) => {
      await gotoDashboard('/organization/integrations');
      await expect(page.getByText('Administrator Access Required')).toBeVisible();
      await expect(page.getByRole('link', { name: 'My access' })).toBeVisible();
      await page.getByRole('button', { name: 'Search settings' }).click();
      await page.getByRole('dialog').getByRole('combobox').fill('support');
      await expect(page.getByText('No matching settings')).toBeVisible();
      await page.keyboard.press('Escape');
      await gotoDashboard('/organization/audit-log');
      await expect(page.getByText('Access Denied')).toBeVisible();
    });
  });
});
