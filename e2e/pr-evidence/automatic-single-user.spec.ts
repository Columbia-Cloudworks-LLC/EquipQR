import { test, expect } from '../user/fixtures/equipqr-test';
import { pinContextToOrg } from '../user/shared/auth-helpers';
import { createE2EAdminClient, resetFreshStartOnboardingFixture } from '../user/shared/fresh-start-reset';
import { authStatePath, freshStartOrgId, pendingInviteeUserId } from '../user/shared/seed-data';
import { evidencePause, evidenceScreenshot } from './shared/evidence-helpers';

test.use({ storageState: authStatePath('onboardingOwner') });

test('a solo owner keeps a service draft when someone joins @pr-evidence', async ({
  page, context, baseURL, gotoDashboard, assertHealthyShell,
}) => {
  test.skip(!baseURL || !['localhost', '127.0.0.1'].includes(new URL(baseURL).hostname), 'Local fixtures only');
  await resetFreshStartOnboardingFixture();
  await pinContextToOrg(context, freshStartOrgId);
  await gotoDashboard('/');
  const start = page.getByRole('button', { name: 'Continue with My shop' });
  await expect(start).toBeVisible({ timeout: 60_000 });
  await evidencePause(page, 900);
  await evidenceScreenshot(page, '01-my-shop', { target: start });
  await start.click();

  await page.getByLabel(/^Manufacturer/i).fill('CAT');
  await page.getByLabel(/^Model/i).fill('320');
  await page.getByLabel(/^Serial Number/i).fill('SHOP-320');
  await page.getByLabel(/^Location/i).fill('Main yard');
  await page.locator('#onboarding-installation').fill('2025-04-01');
  const save = page.getByRole('button', { name: 'Save machine' });
  await evidencePause(page, 800);
  await evidenceScreenshot(page, '02-machine', { target: save });
  await save.click();
  await page.getByTestId('onboarding-finish-button').click();
  await expect(page).toHaveURL(/\/dashboard\/?$/);
  await assertHealthyShell();

  const admin = createE2EAdminClient();
  const { data: machine, error } = await admin.from('equipment').select('id')
    .eq('organization_id', freshStartOrgId).eq('serial_number', 'SHOP-320').single();
  if (error) throw error;
  await gotoDashboard('/dashboard/equipment/' + machine.id + '?createWorkOrder=1');
  const dialog = page.getByRole('dialog');
  const title = dialog.getByLabel(/^Title/i);
  const assignment = dialog.getByText(/Assigned to you\./);
  await expect(assignment).toBeVisible();
  await title.fill('Replace hydraulic hose');
  await evidencePause(page, 900);
  await evidenceScreenshot(page, '03-owner-assignment', { target: assignment });

  await dialog.getByRole('radio', { name: /log completed/i }).click();
  await dialog.getByRole('button', { name: 'Enter a name' }).click();
  const performer = dialog.getByLabel('Name on the service record');
  await performer.fill('Lee Garcia');
  await expect(title).toHaveValue('Replace hydraulic hose');
  await evidencePause(page, 900);
  await evidenceScreenshot(page, '04-service-record', { target: performer });

  // Simulate acceptance on the local fixture while the draft is still open.
  const { error: joinError } = await admin.from('organization_members').insert({
    organization_id: freshStartOrgId, user_id: pendingInviteeUserId, role: 'member', status: 'active',
  });
  if (joinError) throw joinError;
  try {
    const choose = dialog.getByRole('button', { name: 'Choose a member' });
    await expect(choose).toBeVisible({ timeout: 70_000 });
    await expect(performer).toHaveValue('Lee Garcia');
    await expect(title).toHaveValue('Replace hydraulic hose');
    await evidencePause(page, 1200);
    await evidenceScreenshot(page, '05-member-joined', { target: choose });
    await assertHealthyShell();
  } finally {
    const { error: cleanupError } = await admin.from('organization_members').delete()
      .eq('organization_id', freshStartOrgId).eq('user_id', pendingInviteeUserId);
    if (cleanupError) throw cleanupError;
  }
});
