import { test, expect } from '../user/fixtures/equipqr-test';
import { seedWorkOrders } from '../user/shared/seed-data';
import { evidenceScreenshot, evidencePause } from './shared/evidence-helpers';

test.describe('Work order follow-up notes @pr-evidence', () => {
  test('a completed job offers reports and explains how to edit it', async ({
    gotoDashboard,
    assertHealthyShell,
    page,
  }) => {
    const order = seedWorkOrders.completed;
    await gotoDashboard('/work-orders');
    await assertHealthyShell();

    await page.getByPlaceholder(/search work orders/i).fill(order.title);
    const quickActions = page.getByRole('button', { name: 'Quick actions', exact: true });
    await expect(page.getByText(order.title, { exact: true }).first()).toBeVisible();
    await expect(quickActions).toHaveCount(1);
    await quickActions.click();
    const menu = page.getByRole('menu');
    await expect(menu).toContainText(order.title);
    await expect(menu).toContainText('Completed');
    await expect(menu.getByRole('menuitem', { name: /add note/i })).toHaveCount(0);
    await expect(menu.getByRole('menuitem', { name: /service report pdf/i })).toBeVisible();
    await evidenceScreenshot(page, '01-locked-menu', { target: menu });
    await evidencePause(page, 550);
    await page.keyboard.press('Escape');

    await gotoDashboard('/work-orders/' + order.id);
    const reopen = page.getByRole('button', { name: 'Reopen work order' });
    await expect(reopen).toBeVisible();
    await evidenceScreenshot(page, '02-reopen-guidance', { target: reopen });
    await reopen.click();
    const confirmation = page.getByRole('alertdialog');
    await expect(confirmation).toContainText(/from completed to accepted/i);
    await expect(confirmation).not.toContainText(/PM checklist/i);
    await evidenceScreenshot(page, '03-reopen-confirmation', { target: confirmation });
    await evidencePause(page, 650);
    await confirmation.getByRole('button', { name: 'Cancel', exact: true }).click();

    const costs = page.getByText('Itemized Costs', { exact: true });
    await expect(costs).toBeVisible();
    await expect(page.getByText(/tap to add|use add cost/i)).toHaveCount(0);
    await evidenceScreenshot(page, '04-read-only-costs', { target: costs });
    const locked = page.getByText('Notes locked', { exact: true });
    await expect(locked).toBeVisible();
    await expect(page.getByRole('button', {
      name: /^(edit note|delete note|share note|make private)$/i,
    })).toHaveCount(0);
    await evidenceScreenshot(page, '05-locked-notes', { target: locked });
    await evidencePause(page, 800);
  });
});
