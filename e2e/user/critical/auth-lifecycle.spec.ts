import { test, expect } from '../fixtures/equipqr-test';
import {
  loginAndPersistStorageState,
  logoutFromApp,
  quickLogin,
  signInWithEmailPassword,
} from '../shared/auth-helpers';
import { personas, seedEquipment } from '../shared/seed-data';

test.describe('auth lifecycle @critical', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('protected route redirects unauthenticated users to auth', async ({ page }) => {
    await page.goto('/dashboard/equipment');
    await expect(page).toHaveURL(/\/auth/i, { timeout: 60_000 });
  });

  test('private equipment QR sign-in preserves the scanned tag', async ({ page }) => {
    const path = `/qr/equipment/${seedEquipment.cat320.id}`;
    await page.goto(path);
    await expect(page.getByRole('heading', { name: 'Private service records', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Request access', exact: true })).toBeVisible();
    await expect(page.getByText(seedEquipment.cat320.name, { exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page).toHaveURL(`/auth?tab=signin&next=${encodeURIComponent(path)}`, { timeout: 60_000 });
    await expect(page.getByRole('heading', { name: 'Sign in to continue', exact: true })).toBeVisible();
    await expect(page.getByText('Complete sign in to view scanned equipment', { exact: true })).toBeVisible();
  });

  test('pending redirect is restored after email sign-in', async ({ page }) => {
    await page.goto('/dashboard/work-orders');
    await expect(page).toHaveURL(/\/auth/i, { timeout: 60_000 });

    await signInWithEmailPassword(page, personas.owner.email);
    await expect(page).toHaveURL(/\/dashboard\/work-orders/i, { timeout: 60_000 });
  });

  test('email password sign-in reaches dashboard', async ({ page }) => {
    await signInWithEmailPassword(page, personas.admin.email);
    await expect(page).toHaveURL(/\/dashboard/i, { timeout: 60_000 });
    await expect(page.getByRole('button', { name: /user menu/i })).toBeVisible({
      timeout: 60_000,
    });
  });

  test('logout requires auth again for protected routes', async ({ page }) => {
    await quickLogin(page, 'owner');
    await logoutFromApp(page);
    await page.goto('/dashboard');
    await expect(page).toHaveURL(/\/auth|\/$/i, { timeout: 60_000 });
    await loginAndPersistStorageState(page, 'owner');
  });
});
