import { test, expect } from '../fixtures/equipqr-test';
import { openSidebarLink, workspaceMenu } from '../shared/page-helpers';

const dashboardRoutes: Array<{ link: RegExp | string; path: RegExp; parent?: string; label?: string }> = [
  { link: /dashboard/i, label: 'Home', path: /\/dashboard\/?$/ },
  { link: /^equipment$/i, path: /\/dashboard\/equipment/ },
  { link: /work orders/i, path: /\/dashboard\/work-orders/ },
  { link: /fleet map/i, parent: 'Equipment', path: /\/dashboard\/fleet-map/ },
  { link: /^inventory$/i, label: 'Parts', path: /\/dashboard\/inventory/ },
  { link: /part lookup/i, parent: 'Parts', path: /\/dashboard\/part-lookup/ },
  { link: /part alternates/i, parent: 'Parts', path: /\/dashboard\/alternate-groups/ },
  { link: /^teams$/i, path: /\/dashboard\/teams/ },
  { link: /^organization$/i, parent: 'Settings', path: /\/dashboard\/organization/ },
  { link: /^reports$/i, path: /\/dashboard\/reports/ },
  { link: /pm templates/i, path: /\/dashboard\/pm-templates/ },
];

test.describe('dashboard navigation @critical', () => {
  test.beforeEach(async ({ gotoDashboard }) => {
    await gotoDashboard('/');
  });

  for (const { link, path, parent, label } of dashboardRoutes) {
    test(`navigation opens ${String(link)}`, async ({ page, assertHealthyShell, consoleErrors }) => {
      void consoleErrors;
      const updated = await page.locator('.device-shell').isVisible();
      if (updated && parent) {
        if (parent === 'Settings') {
          await (await workspaceMenu(page)).getByRole('link', { name: 'Settings' }).click();
          await page.getByRole('button', { name: 'Organization', exact: true }).click();
          await page.getByRole('menuitem', { name: 'Overview' }).click();
        } else {
          await openSidebarLink(page, parent);
          await page.getByRole('navigation', { name: parent + ' views' }).getByRole('link', { name: link }).click();
        }
      } else {
        await openSidebarLink(page, updated && label ? label : link);
      }
      await expect(page).toHaveURL(path, { timeout: 60_000 });
      await assertHealthyShell();
    });
  }
});
