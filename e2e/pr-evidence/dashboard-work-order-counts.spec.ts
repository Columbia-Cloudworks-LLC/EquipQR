import { test, expect } from '../user/fixtures/equipqr-test';
import { pinContextToApex } from '../user/shared/auth-helpers';
import { evidencePause, evidenceScreenshot } from './shared/evidence-helpers';

test('dashboard counts survive a capped work order response @pr-evidence', async ({
  page, context, gotoDashboard,
}) => {
  await pinContextToApex(context);
  // Keep real local PostgREST filters, auth and count headers. Only constrain the
  // result page, so the small seeded organization exercises the large-list path.
  let cap = false;
  let counts = 0;
  await page.route('**/rest/v1/work_orders?*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.searchParams.get('select') !== 'status,due_date') return route.fallback();
    if (request.method() === 'HEAD') counts++;
    if (cap && request.method() === 'GET') {
      url.searchParams.set('limit', '1');
      return route.continue({ url: url.href });
    }
    return route.fallback();
  });

  await gotoDashboard('/dashboard');
  const card = page.locator('[aria-label="View all work orders"]');
  const active = card.getByText(/^\d+ active$/);
  await expect(active).toBeVisible();
  const label = await active.innerText();
  await evidencePause(page, 1000);
  const value = card.getByTestId('total-work-orders-value');
  const total = await value.innerText();
  expect(Number(total)).toBeGreaterThan(1);
  expect(counts).toBe(0);
  await evidencePause(page, 700);
  await evidenceScreenshot(page, '01-complete-results', { target: card });

  cap = true;
  await page.reload();
  await expect.poll(() => counts).toBe(3);
  await expect(active).toHaveText(label);
  await expect(value).toHaveText(total);
  await evidencePause(page, 800);
  await evidenceScreenshot(page, '02-one-row-response', { target: card });
});
