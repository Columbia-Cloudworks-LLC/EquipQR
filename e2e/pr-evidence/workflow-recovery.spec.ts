import { test, expect } from '../user/fixtures/equipqr-test';
import { seedEquipment, seedWorkOrders } from '../user/shared/seed-data';
import { evidencePause, evidenceScreenshot } from './shared/evidence-helpers';

test.describe('Shop workflow fixes @pr-evidence', () => {
  test('reviews a reopened balance, corrects a PM title and retains a conflicting Start', async ({
    page, context, gotoDashboard,
  }) => {
    const base = new URL(process.env.PR_EVIDENCE_BASE_URL ?? 'http://localhost:8080');
    test.skip(!['localhost', '127.0.0.1'].includes(base.hostname), 'Local demo equipment only');
    const machine = seedEquipment.cat320;
    const checked = '2026-12-22T14:00:00Z';
    // Local receipts have no live QuickBooks account. Model the paid -> partial RPC response.
    await page.route('**/rest/v1/rpc/finished_paperwork*', route => {
      const action = route.request().postDataJSON().p_action;
      if (action !== 'desk') return route.fallback();
      return route.fulfill({ json: {
        admin: true, settings: { enabled: true }, items: [],
        teams: [{ id: 'shop', name: 'Heavy Equipment' }], members: [{ id: 'tech', name: 'Alex' }],
        equipment: [{ ...machine, serial: machine.serialNumber, teamId: 'shop' }],
        slips: [{
          id: 'receipt', revision: 1, state: 'posted', workOrderId: seedWorkOrders.completed.id,
          paper: {
            reference: 'WO-711', customer: 'Apex', equipment: machine.name, serial: machine.serialNumber,
            serviceDate: '2026-12-19', author: 'Alex', notes: 'Hydraulic filter service',
            teamId: 'shop', equipmentId: machine.id, performerId: 'tech',
            invoiceDate: '2026-12-19', dueDate: '2027-01-18', disposition: 'invoice', holds: [],
            lines: [{ id: 'service', kind: 'labor', quantity: 60, unit: 'min', description: 'Hydraulic service',
              priceCents: 10000, priceSource: 'shop', usage: 'none' }],
          },
          invoice: {
            id: '711', number: 'EQ-711', realmId: 'local', environment: 'sandbox', payer: 'Apex',
            totalCents: 10000, taxCents: 0, currentTotalCents: 10825, currentTaxCents: 825,
            paidAt: '2026-12-20T14:00:00Z', status: 'partially_paid', balanceCents: 6400,
            amountsCheckedAt: checked, lastCheck: checked, lastChange: checked,
          },
        }],
      } });
    });
    await gotoDashboard('/dashboard/finished-paperwork?slip=receipt');
    const balance = page.getByText('Partially paid · Apex · Balance $64.00');
    await expect(balance).toBeVisible();
    await expect(page.getByText(/^Paid /)).toHaveCount(0);
    await evidencePause(page, 900);
    await evidenceScreenshot(page, '01-reopened-invoice', { target: balance });
    await page.getByRole('button', { name: /My stack/ }).click();
    const card = page.getByRole('button', { name: /WO-711/ });
    await expect(card).toContainText('Partially paid · Balance $64.00');
    await evidencePause(page, 850);
    await evidenceScreenshot(page, '02-outstanding-balance', { target: card });

    // Keep the seeded schedule and work orders unchanged on repeated captures.
    await page.route('**/rest/v1/rpc/manage_pm_drafts*', route => {
      if (route.request().postDataJSON().p_action !== 'inbox') return route.fallback();
      return route.fulfill({ json: [{
        equipmentId: machine.id, equipmentName: machine.name, configured: true, paused: false,
        template: 'Hydraulic service', templateId: 'filter', hold: null, intervalType: 'hours', intervalValue: 250,
        extraValue: null, lastDate: '2026-12-01', lastHours: 0, lastPmId: null, meterFromHistory: false,
        serviceDue: true, fromHistory: false, dueDate: null, dueHours: 250, meter: 258, workOrderId: null,
        draftId: 'draft', title: 'Hydraulic service · ' + machine.name, description: 'Meter service due at 250 h',
      }] });
    });
    await gotoDashboard('/dashboard/work-orders');
    await page.getByRole('button', { name: 'Review PM draft' }).click();
    const dialog = page.getByRole('dialog');
    const title = dialog.getByLabel('Work order title');
    const submit = dialog.getByRole('button', { name: 'Submit work order' });
    await title.fill('Hydraulic service · CAT 320 Excavator · Inspect hoses, change the filter and record pressure readings');
    await expect(submit).toBeDisabled();
    await title.press('Home');
    await evidencePause(page, 800);
    await evidenceScreenshot(page, '03-shorten-title', { target: dialog });
    await title.fill('CAT 320 · Hydraulic filter');
    await expect(submit).toBeEnabled();
    await evidencePause(page, 800);
    await evidenceScreenshot(page, '04-ready-for-review', { target: dialog });
    await dialog.getByRole('button', { name: 'Cancel' }).click();

    const job = seedWorkOrders.submitted;
    const revision = '2026-12-28T15:00:00.000Z';
    const writes: string[] = [];
    await page.route('**/rest/v1/work_orders?*', route => {
      const request = route.request();
      const filters = new URL(request.url()).searchParams;
      if (request.method() !== 'PATCH' || filters.get('id') !== 'eq.' + job.id) return route.fallback();
      writes.push(request.postDataJSON().status);
      // Accept succeeds, then dispatch changes the record before Start reaches it.
      if (writes.length === 1) return route.fulfill({ json: [{ id: job.id, updated_at: revision }] });
      expect(filters.get('updated_at')).toBe('eq.' + revision);
      return route.fulfill({ json: [] });
    });
    await gotoDashboard('/dashboard/work-orders/' + job.id);
    await page.getByRole('button', { name: /^Accept/i }).first().click();
    await dialog.getByRole('combobox', { name: /assign to/i }).click();
    await page.getByRole('option', { name: 'Me', exact: true }).click();
    await context.setOffline(true);
    try {
      await expect(page.getByText(/currently offline/i).first()).toBeVisible();
      await dialog.getByRole('button', { name: /accept & assign/i }).click();
      await page.getByRole('button', { name: /^Start Work$/i }).first().click();
      await expect(page.getByText(/2 items saved locally/).first()).toBeVisible();
    } finally {
      await context.setOffline(false);
    }
    const retry = page.getByRole('button', { name: 'Retry', exact: true }).first();
    await expect(page.getByText(/1 item failed to sync/).first()).toBeVisible({ timeout: 30000 });
    expect(writes).toEqual(['assigned', 'in_progress']);
    await expect(page.getByRole('button', { name: 'Dismiss', exact: true })).toHaveCount(0);
    await expect(page.getByText(/Status change will sync when your connection returns/).first()).toBeHidden();
    await evidencePause(page, 900);
    await evidenceScreenshot(page, '05-retained-start', { target: retry });
    await page.getByRole('button', { name: 'Review change', exact: true }).click();
    const review = page.getByRole('alertdialog');
    await expect(review).toContainText('In Progress');
    await evidencePause(page, 850);
    await evidenceScreenshot(page, '06-review-one-change', { target: review });
    await review.getByRole('button', { name: 'Keep change' }).click();
    await expect(retry).toBeVisible();
  });
});
