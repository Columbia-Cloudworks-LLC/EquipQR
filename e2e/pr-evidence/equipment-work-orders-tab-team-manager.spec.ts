import { test, expect } from '../user/fixtures/equipqr-test';
import { pinContextToApex } from '../user/shared/auth-helpers';
import { authStatePath } from '../user/shared/seed-data';
import { evidencePause, evidenceScreenshot } from './shared/evidence-helpers';

/**
 * #1729: a manager of the equipment's team (who is not an org owner/admin)
 * gets the assign control on the equipment's Work Orders tab.
 *
 * Irene is an organization member at Apex and manages Heavy Equipment.
 * The local seed keeps Tom as a technician so both roles can run together.
 */
const EQUIPMENT_ID = 'aa0e8400-e29b-41d4-a716-446655440001'; // John Deere 850L Dozer, Heavy Equipment Team

test.describe('Equipment Work Orders tab, team manager @pr-evidence', () => {
  test.use({ storageState: authStatePath('industrialOwner') });

  test('team manager gets the assign control on the equipment tab', async ({ page, gotoDashboard }) => {
    await pinContextToApex(page.context());
    await gotoDashboard(`/equipment/${EQUIPMENT_ID}?tab=work-orders`);

    await expect(page.getByRole('heading', { name: 'Work Orders', level: 3 })).toBeVisible({ timeout: 60_000 });
    await evidencePause(page, 800);

    const title = page.getByText('Replace Hydraulic Filter', { exact: true }).first();
    const card = page.locator('[role="button"]').filter({ has: title }).last();
    await expect(card).toBeVisible({ timeout: 60_000 });

    // The assignee chip is the Quick Assignment popover trigger only when
    // canEditAssignment is true. Before #1729 it was plain text for managers.
    const assignTrigger = card.getByText('Unassigned', { exact: true });
    await expect(assignTrigger).toHaveAttribute('aria-haspopup', 'dialog');
    await evidencePause(page, 800);
    await evidenceScreenshot(page, '01-team-manager-assign-control', { target: card });

    // Prepare the choices while connected, then lose signal before the edit.
    await assignTrigger.click();
    await page.getByRole('combobox').filter({ hasText: /select assignee/i }).click();
    const technician = page.getByRole('option').filter({ hasText: /Tom Technician/ });
    await expect(technician).toBeVisible();
    await page.context().setOffline(true);
    await page.waitForFunction(() => !navigator.onLine);
    await technician.click();
    await expect(page.getByText(/1 item saved locally/i)).toBeVisible();
    await expect(card.getByText('Tom Technician', { exact: true })).toBeVisible();
    await expect(card.getByText('Assigned', { exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await evidenceScreenshot(page, '02-assignment-saved-offline', { target: card });
    // The isolated browser closes offline so this test never changes the seed.
  });
});
