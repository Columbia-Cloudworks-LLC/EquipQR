import { test, expect } from '../user/fixtures/equipqr-test';
import { evidencePause, evidenceScreenshot } from './shared/evidence-helpers';

test.describe('Equipment manuals @pr-evidence', () => {
  test('shares one Drive link across a model and keeps new matches in review', async ({ gotoDashboard, page }) => {
    await gotoDashboard('/dashboard/equipment');
    await page.getByRole('button', { name: 'Manual library' }).click();
    const dialog = page.getByRole('dialog', { name: 'Manual library' });
    const button = (name: string | RegExp) => dialog.getByRole('button', { name, exact: true });
    const title = '320 GC excavator service manual';
    await button('Add manuals').click();
    await button('Keep in Google Drive').click();
    // Only a reference is stored. The local demo never requests a Google file.
    await dialog.getByLabel('Google Drive file link').fill('https://drive.google.com/file/d/EquipQR-Demo-320GC/view');
    await evidencePause(page, 850);
    await evidenceScreenshot(page, '01-drive-link', { target: button('Add link') });
    await button('Add link').click();
    await dialog.getByLabel('Manual title').fill(title);
    await button('Choose equipment').click();
    await dialog.getByLabel('Filter by model').selectOption({ label: 'Caterpillar 320 GC' });
    await button(/^Select all \d+ matches$/).click();
    const attach = button(/^Attach to \d+ machines$/);
    await expect(attach).toBeEnabled();
    await evidencePause(page, 1200);
    await evidenceScreenshot(page, '02-bulk-assignment', { target: attach });
    await attach.click();
    await expect(dialog.getByText('Manual saved', { exact: true })).toBeVisible();
    await button('Done').click();
    await button('Library').click();
    await dialog.getByLabel('Search manual library').fill(title);
    await expect(dialog.getByText(/Drive link · \d+ machines/)).toBeVisible();
    await evidencePause(page, 1000);
    await evidenceScreenshot(page, '03-shared-manual', { target: button('Manage') });
    await button('Manage').click();
    const editor = page.getByRole('dialog', { name: 'Manage manual' });
    await editor.getByText(/^Compatibility rules/).click();
    await editor.getByRole('checkbox', { name: 'Caterpillar 320 GC', exact: true }).check();
    const automatic = editor.getByRole('checkbox', { name: /Automatically assign/ });
    await expect(automatic).toBeEnabled();
    await expect(automatic).not.toBeChecked();
    await evidencePause(page, 1400);
    await evidenceScreenshot(page, '04-review-by-default', { target: automatic });

    // Leave the local fleet as it was so the same walkthrough can be repeated.
    await editor.getByRole('button', { name: 'Clear matches' }).click();
    await editor.getByRole('button', { name: 'Save for 0 machines' }).click();
    await button('Manage').click();
    await editor.getByRole('button', { name: 'Delete unused manual' }).click();
    await editor.getByRole('button', { name: 'Delete all versions permanently' }).click();
    await expect(dialog.getByText('No manuals yet.', { exact: false }).or(dialog.getByText('No matching manuals.'))).toBeVisible();
  });
});
