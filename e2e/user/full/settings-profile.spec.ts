import { test, expect } from '../fixtures/equipqr-test';
import { personas } from '../shared/seed-data';

test.describe('settings profile @full', () => {
  test('settings shows profile and notification sections', async ({ gotoDashboard, page, assertHealthyShell }) => {
    await gotoDashboard('/settings');
    await assertHealthyShell();
    await expect(page.getByText(/profile|account|personalization|notifications/i).first()).toBeVisible({
      timeout: 60_000,
    });
    await expect(page.getByText(personas.owner.displayName, { exact: false }).first()).toBeVisible({
      timeout: 60_000,
    });
  });

  test('settings privacy section links to the DSR cockpit', async ({
    gotoDashboard,
    page,
    assertHealthyShell,
  }) => {
    await gotoDashboard('/settings');
    await assertHealthyShell();
    const data = page.getByRole('link', { name: 'Data & privacy', exact: true });
    await expect(data).toHaveAttribute('href', '/dashboard/organization#data');
    await data.click();
    await expect(page).toHaveURL('/dashboard/organization#data');
    await assertHealthyShell();
    await expect(page.getByRole('heading', { name: 'Data & privacy', exact: true, level: 1 })).toBeVisible();
    const requests = page.getByRole('link').filter({
      has: page.getByRole('heading', { name: 'Privacy requests', exact: true, level: 2 }),
    });
    await expect(requests).toHaveAttribute('href', '/dashboard/dsr');
    await requests.click();
    await expect(page).toHaveURL(/\/dashboard\/dsr\/?$/);
    await assertHealthyShell();
    await expect(page.getByRole('heading', { name: 'Privacy requests', exact: true, level: 1 })).toBeVisible({
      timeout: 60_000,
    });
  });
});
