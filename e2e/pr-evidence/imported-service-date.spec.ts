import type { Page } from '@playwright/test';
import { test, expect } from '../user/fixtures/equipqr-test';
import { pinContextToOrg } from '../user/shared/auth-helpers';
import { apexOrgId, apexOwnerId, seedWorkOrders } from '../user/shared/seed-data';
import { evidencePause, evidenceScreenshot } from './shared/evidence-helpers';

const job = seedWorkOrders.completed;
const service = '2026-11-25T12:00:00.000Z';
const entered = '2026-12-27T14:00:00.000Z';
const invoiceNumber = 'EQ-2026-12345678901234567890';

// Exercise the imported and invoiced state without writing to a shop or contacting QuickBooks.
async function showImportedOrder(page: Page) {
  await page.route('**/rest/v1/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const table = url.pathname.split('/').at(-1);
    if (request.method() === 'OPTIONS') return route.continue();
    if (table === 'get_user_quickbooks_permission') return route.fulfill({ json: true });
    if (table === 'get_quickbooks_connection_status') {
      return route.fulfill({ json: [{ is_connected: true, environment: 'sandbox' }] });
    }
    if (request.method() !== 'GET') return route.continue();
    if (url.searchParams.get('work_order_id') === 'eq.' + job.id) {
      if (table === 'work_order_status_history') {
        return route.fulfill({ json: [{
          id: 'ec000000-0101-4123-abcd-000000000008', work_order_id: job.id,
          old_status: null, new_status: 'completed', changed_by: apexOwnerId,
          changed_at: service, reason: 'Completion reported on paper', metadata: null,
          is_historical_creation: true, profiles: { name: 'Alex Apex' },
        }] });
      }
      if (table === 'quickbooks_export_logs') {
        const invoice = {
          work_order_id: job.id, status: 'success', created_at: entered,
          quickbooks_invoice_id: '1001', quickbooks_invoice_number: invoiceNumber,
          quickbooks_environment: 'sandbox',
        };
        return route.fulfill({ json: request.headers().accept?.includes('object') ? invoice : [invoice] });
      }
    }
    if (table !== 'work_orders') return route.continue();
    const response = await route.fetch();
    if (!response.ok()) return route.fulfill({ response });
    const data = await response.json();
    const paperOrder = (row: { id: string } | null) => row?.id !== job.id ? row : {
      ...row, is_historical: true, historical_start_date: service, completed_date: service,
      created_date: entered, due_date: null, has_pm: false, assignee_id: null,
      quickbooks_sync_excluded: false, invoice_status: 'draft', invoice_balance_cents: 192324,
      quickbooks_invoice_number: invoiceNumber,
      description: 'Track tension adjusted. Service recorded from the paper work order.',
    };
    return route.fulfill({ response, json: Array.isArray(data) ? data.map(paperOrder) : paperOrder(data) });
  });
}

test('correct a paper completion and find its invoice @pr-evidence', async ({
  page, context, gotoDashboard, assertHealthyShell,
}) => {
  test.setTimeout(150_000);
  await pinContextToOrg(context, apexOrgId);
  await showImportedOrder(page);
  await gotoDashboard('/work-orders/' + job.id);
  await assertHealthyShell();
  const width = page.viewportSize()!.width;
  const mobile = width < 768;
  await expect(page.getByText(/Saved balance \$1,923\.24/).filter({ visible: true }).first()).toBeVisible({ timeout: 25_000 });
  await evidencePause(page, 900);
  await evidenceScreenshot(page, '01-balance');

  if (mobile) {
    await page.getByRole('button', { name: /Open work order quick actions/ }).click();
    const view = page.getByRole('button', { name: 'View invoice in QuickBooks' });
    await expect(view).toBeVisible();
    await view.focus();
    await expect(view).toBeInViewport({ ratio: 1 });
    const box = (await view.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    await evidencePause(page, 600);
    await evidenceScreenshot(page, '02-invoice-action');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: /Events & Times/ }).click();
  }

  const date = page.getByText('Service date', { exact: true }).filter({ visible: true }).first();
  await expect(date).toBeVisible({ timeout: 15_000 });
  await date.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await expect(page.getByText('Recorded by', { exact: true }).filter({ visible: true }).first()).toBeVisible();
  await evidencePause(page, 700);
  await evidenceScreenshot(page, '03-service-record');
  await page.getByRole('button', { name: 'Edit Timeline' }).click();
  const editor = page.getByRole('dialog').filter({ hasText: 'Completed · Service date and time' });
  const save = editor.getByRole('button', { name: 'Save service date' });
  await expect(save).toBeDisabled();
  await editor.getByRole('button', { name: /Nov 25, 2026/i }).click();
  const time = page.getByLabel('Time', { exact: true });
  await time.fill((await time.inputValue()).slice(0, 3) + '01');
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(save).toBeEnabled();
  await evidencePause(page, 700);
  await evidenceScreenshot(page, '04-corrected-service-time');
});
