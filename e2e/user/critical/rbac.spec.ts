import { test, expect } from '../fixtures/equipqr-test';
import { newPersonaPage, pinContextToApex, gotoDashboardRoute } from '../shared/auth-helpers';
import {
  expectNavigationLinkHidden,
  expectNavigationLinkVisible,
  pauseForWatchMode,
  workspaceMenu,
} from '../shared/page-helpers';

test.describe('RBAC @critical', () => {
  test('owner sees admin-only sidebar items', async ({ page, gotoDashboard }) => {
    await gotoDashboard('/');
    await expectNavigationLinkVisible(page, /pm templates/i);
    // Private cases belong in organization settings, outside the public legal links.
    await expectNavigationLinkHidden(page, /dsr cockpit/i);
    // Audit log moved out of main navigation into org settings (#1122).
    await expectNavigationLinkHidden(page, /audit log/i);

    const mobileSidebar = page.locator('[data-mobile="true"][data-sidebar="sidebar"]');
    if (await page.locator('.device-shell').isVisible()) {
      const menu = await workspaceMenu(page);
      if (await page.getByRole('button', { name: 'Legal links' }).isVisible()) {
        await page.getByRole('button', { name: 'Legal links' }).click();
      } else {
        await menu.getByRole('button', { name: 'Help' }).click();
      }
      await expect(page.getByRole('menuitem', { name: 'Privacy Policy' })).toBeVisible();
      await expect(page.getByRole('menuitem', { name: /dsr cockpit|privacy requests/i })).toHaveCount(0);
      await page.keyboard.press('Escape');
      await expect(page.getByRole('menu')).toHaveCount(0);
      await (await workspaceMenu(page)).getByRole('link', { name: 'Settings' }).click();
      await page.getByRole('button', { name: 'Organization', exact: true }).click();
      await page.getByRole('menuitem', { name: 'Data & privacy' }).click();
    } else if (await mobileSidebar.isVisible()) {
      // The previous phone layout hides the footer and exposes privacy requests through settings.
      await mobileSidebar.getByRole('link', { name: 'Organization', exact: true }).click();
      await page.getByRole('button', { name: 'Open settings menu' }).click();
      await page.getByRole('link', { name: 'Data & privacy' }).click();
    } else {
      await page.getByRole('button', { name: /legal links/i }).click();
      const legalMenu = page
        .getByRole('menu')
        .filter({ hasText: /terms of service|privacy policy|do not sell/i });
      await expect(legalMenu.getByRole('menuitem', { name: /dsr cockpit/i })).toBeVisible({
        timeout: 10_000,
      });
      return;
    }
    await expect(page.getByRole('link', { name: /Privacy requests/i })).toHaveAttribute('href', '/dashboard/dsr');
  });

  test('admin sees admin-only sidebar items', async ({ browser }) => {
    const { context, page } = await newPersonaPage(browser, 'admin');
    await pinContextToApex(context);
    await gotoDashboardRoute(page, '/');
    await expectNavigationLinkVisible(page, /pm templates/i);
    await expectNavigationLinkHidden(page, /audit log/i);
    await pauseForWatchMode(page);
    await context.close();
  });

  test('technician does not see admin-only PM Templates link', async ({ browser }) => {
    const { context, page } = await newPersonaPage(browser, 'technician');
    await pinContextToApex(context);
    await page.goto('/dashboard');
    await expectNavigationLinkHidden(page, /pm templates/i);
    await expectNavigationLinkHidden(page, /audit log/i);
    await pauseForWatchMode(page);
    await context.close();
  });

  test('owner can open Create Team on teams page', async ({ page }) => {
    await page.goto('/dashboard/teams');
    await expect(page.getByRole('button', { name: /create team/i }).first()).toBeVisible({
      timeout: 60_000,
    });
  });

  test('technician teams page hides Create Team', async ({ browser }) => {
    const { context, page } = await newPersonaPage(browser, 'technician');
    await pinContextToApex(context);
    await page.goto('/dashboard/teams');
    await expect(page.getByRole('button', { name: /create team/i })).toHaveCount(0);
    await pauseForWatchMode(page);
    await context.close();
  });
});
