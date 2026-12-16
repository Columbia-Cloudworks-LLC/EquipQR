import { test, expect } from '../user/fixtures/equipqr-test';
import { seedWorkOrders } from '../user/shared/seed-data';
import { evidencePause, evidenceScreenshot } from './shared/evidence-helpers';

test.describe('Shop work orders @pr-evidence', () => {
  test('inspect an order and switch to cards', async ({ gotoDashboard, page, isMobile }) => {
    test.skip(isMobile, 'The queue and cards toggle are desktop controls.');
    await gotoDashboard('/dashboard/work-orders');
    const queue = page.getByRole('region', { name: 'Work queue' });
    const row = queue.getByRole('button').nth(1);
    const panel = page.getByRole('complementary', { name: 'Selected work order' });
    await expect(row).toBeVisible();
    await evidencePause(page, 900);
    await row.click();
    await expect(row).toHaveAttribute('aria-pressed', 'true');
    const destination = await queue.getByRole('link').nth(1).getAttribute('href');
    if (!destination) throw new Error('The selected queue row has no work order link.');
    await expect(panel.getByRole('link', { name: 'Open work order', exact: true }))
      .toHaveAttribute('href', destination);
    await evidencePause(page, 900);
    await evidenceScreenshot(page, '01-work-queue', { target: row });

    const cards = page.getByRole('radio', { name: 'Cards view' });
    await cards.click();
    await expect(cards).toHaveAttribute('aria-checked', 'true');
    await expect(queue).toBeHidden();
    await expect(panel).toBeHidden();
    await evidencePause(page, 1100);
    await evidenceScreenshot(page, '02-work-order-cards', { target: cards });
    await evidencePause(page, 750);
  });

  test('open field actions without changing a job', async ({ gotoDashboard, page, isMobile }) => {
    test.skip(!isMobile, 'Capture the phone layout with --mobile.');
    await gotoDashboard(`/dashboard/work-orders/${seedWorkOrders.oilChange.id}`);
    const actions = page.getByRole('button', { name: /open work order quick actions/i });
    await expect(page.getByRole('heading', { name: seedWorkOrders.oilChange.title })).toBeVisible();
    await evidencePause(page, 1000);
    await evidenceScreenshot(page, '01-mobile-job', { target: actions });

    await actions.click();
    const note = page.getByRole('button', { name: /add note or photo/i });
    await expect(note).toBeVisible();
    await evidencePause(page, 900);
    await evidenceScreenshot(page, '02-field-actions', { target: note });
    await evidencePause(page, 900);
  });
});
