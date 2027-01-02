import { test, expect } from '../user/fixtures/equipqr-test';
import { pinContextToOrg } from '../user/shared/auth-helpers';
import { apexOrgId, authStatePath, seedWorkOrders } from '../user/shared/seed-data';
import { evidenceScreenshot, evidencePause } from './shared/evidence-helpers';

test.use({ storageState: authStatePath('admin') });

test('record a confirmed shop update and reopen the order @pr-evidence', async ({
  page, context, gotoDashboard, assertHealthyShell,
}) => {
  await pinContextToOrg(context, apexOrgId);
  await gotoDashboard('/dashboard/work-orders/' + seedWorkOrders.hydraulicFilter.id);
  await assertHealthyShell();
  const updates = page.getByRole('region', { name: 'Request updates' });
  const post = updates.getByRole('button', { name: 'Post shop update' });
  await expect(updates.getByText('Opened by the shop', { exact: true })).toBeAttached();
  const accept = page.getByRole('button', { name: 'Accept', exact: true }).first();
  if (await accept.isVisible()) {
    await accept.click();
    const dialog = page.getByRole('dialog', { name: /Accept Work Order/i });
    await dialog.getByRole('combobox').click();
    await page.getByRole('option', { name: 'Leave Unassigned' }).click();
    await dialog.getByRole('button', { name: 'Accept', exact: true }).click();
    await expect(dialog).not.toBeVisible();
    await expect(updates.getByText('Accepted', { exact: true })).toBeAttached();
  }
  await post.click();
  await updates.getByRole('button', { name: 'Work scheduled' }).click();
  await updates.getByLabel('Scheduled start', { exact: false }).fill('2032-04-16T08:30');
  const submit = updates.getByRole('button', { name: 'Share update' });
  await evidencePause(page, 600);
  await evidenceScreenshot(page, '01-confirm-visit', { target: submit });
  await submit.click();
  await expect(post).toBeVisible();
  await post.click();
  await updates.getByRole('button', { name: 'Part ordered' }).click();
  await submit.click();
  await expect(post).toBeVisible();
  await post.click();
  await updates.getByRole('button', { name: 'Waiting for a part' }).click();
  await submit.click();
  await expect(post).toBeVisible();
  await page.reload();
  await expect(updates.getByText('Waiting for a part', { exact: true }).first()).toBeVisible();
  await updates.locator('summary').click();
  await expect(updates.getByText('Request received')).toBeVisible();
  await expect(updates.getByText('Opened by the shop')).toHaveCount(1);
  await expect(updates.getByText(/Work scheduled for/).first()).toBeVisible();
  await expect(updates.getByText('Part ordered', { exact: true }).first()).toBeVisible();
  await evidencePause(page, 700);
  await evidenceScreenshot(page, '02-shared-history', { target: updates.getByText('Request received') });
});
