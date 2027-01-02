import { test, expect, quickLogin } from '../user/fixtures/equipqr-test';
import { evidenceScreenshot, evidencePause } from './shared/evidence-helpers';

test.use({ storageState: { cookies: [], origins: [] } });

test('company review and role reset @pr-evidence', async ({ page, gotoDashboard, assertHealthyShell, baseURL }) => {
  if (new URL(baseURL ?? '').hostname !== 'localhost') throw new Error('Use the local dev stack');
  await quickLogin(page, 'owner');
  // Deterministic, local-only provider responses. No real Intuit consent or financial writes.
  let confirmed = false;
  const connectionId = '28f41be4-df38-4b8c-a80f-e68cd9f36333';
  await page.route('**/rest/v1/rpc/get_quickbooks_connection_status**', route => route.fulfill({
    json: [{
      is_connected: confirmed, company_name: 'Sample Workshop', environment: 'sandbox', connection_id: connectionId,
      realm_id: '101', can_confirm: !confirmed, switching: true, mapping_count: 2,
      review_state: confirmed ? null : 'review', is_refresh_token_valid: confirmed,
      review_deadline: new Date(Date.now() + 900_000).toISOString(),
    }],
  }));
  await page.route('**/functions/v1/quickbooks-connection', route => {
    const payload = route.request().postDataJSON();
    expect(payload).toMatchObject({ connectionId, action: 'confirm', clearLinks: true });
    confirmed = true;
    return route.fulfill({ json: { result: 'confirmed' } });
  });

  await gotoDashboard('/organization/integrations');
  await assertHealthyShell();
  const review = page.getByRole('region', { name: 'Review QuickBooks company' });
  const approve = review.getByRole('button', { name: 'Use this company' });
  await expect(approve).toBeDisabled();
  await expect(page.getByText(/Loading organization folder/i)).toHaveCount(0);
  await review.evaluate(element => element.scrollIntoView({ block: 'center' }));
  await evidencePause(page, 400);
  await evidenceScreenshot(page, '01-review-company', { target: review });
  await review.getByRole('checkbox').check();
  await evidencePause(page, 500);
  await approve.click();
  const disconnect = page.getByRole('button', { name: /^Disconnect$/ }).last();
  await expect(approve).toBeHidden();
  await disconnect.click();
  const dialog = page.getByRole('alertdialog');
  await expect(dialog).toContainText('Sample Workshop');
  await evidenceScreenshot(page, '02-disconnect-safely', { target: dialog });
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(disconnect).toBeVisible();

  await gotoDashboard('/organization/members');
  const open = page.getByRole('button', { name: 'Invite Member', exact: true }).first();
  await open.click();
  const invite = page.getByRole('dialog');
  await invite.getByRole('combobox').click();
  await page.getByRole('option', { name: 'Admin' }).click();
  await expect(invite).toContainText('Admins can manage');
  await evidenceScreenshot(page, '03-admin-permissions', { target: invite });
  await invite.getByRole('button', { name: 'Cancel' }).click();
  await open.click();
  await expect(invite.getByRole('combobox')).toContainText('Member');
  await expect(invite.getByLabel('Email Address')).toHaveValue('');
  await evidenceScreenshot(page, '04-fresh-invitation', { target: invite });
  await assertHealthyShell();
});
