import { test, expect } from '../user/fixtures/equipqr-test';
import { pinContextToApex } from '../user/shared/auth-helpers';
import { evidencePause, evidenceScreenshot } from './shared/evidence-helpers';

test('review submitted requests even when the current list is empty @pr-evidence', async ({
  page, context, gotoDashboard, assertHealthyShell,
}) => {
  await pinContextToApex(context);
  const count = page.waitForResponse(response => {
    const url = new URL(response.url());
    return response.request().method() === 'HEAD' && url.pathname.endsWith('/work_orders') &&
      url.searchParams.get('status') === 'eq.submitted' && url.searchParams.has('or');
  });
  await gotoDashboard('/dashboard/work-orders?view=list&status=completed&team=all');
  const search = page.getByRole('textbox', { name: 'Search work orders' });
  await search.fill('Overnight service call');
  await search.press('Enter');
  await expect(page.getByText('No work orders match your current filters.')).toBeVisible();
  const review = page.getByRole('button', { name: 'Review submitted' });
  await expect(review).toBeVisible();
  const pmCount = await count;
  expect(pmCount.ok()).toBe(true);
  const expected = Number(pmCount.headers()['content-range']?.split('/')[1]);
  expect(Number.isFinite(expected)).toBe(true);
  const cue = page.getByRole('status').filter({ hasText: /submitted request/ });
  await expect(cue).toBeVisible();
  if (expected > 0) await expect(cue).toContainText(expected + ' PM');
  await evidencePause(page, 800);
  await evidenceScreenshot(page, '01-hidden-by-list-filters', { target: review });

  await review.click();
  const results = page.getByRole('region', { name: 'Submitted requests' });
  await expect(search).toHaveValue('');
  await expect(results.getByText('Submitted', { exact: true }).first()).toBeVisible();
  const url = new URL(page.url());
  expect(url.searchParams.get('team')).toBe('all');
  expect(url.searchParams.get('sort')).toBe('created:asc');
  expect(url.searchParams.get('status')).toBe('submitted');
  await evidencePause(page, 800);
  await evidenceScreenshot(page, '02-submitted-oldest-first', {
    target: results.getByText('Submitted', { exact: true }).first(),
  });
  await expect(page.getByRole('button', { name: 'Clear review' })).toBeVisible();
  await assertHealthyShell();
});
