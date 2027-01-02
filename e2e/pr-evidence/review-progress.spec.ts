import { test, expect } from '../user/fixtures/equipqr-test';
import { pinContextToOrg } from '../user/shared/auth-helpers';
import { authStatePath, apexOrgId } from '../user/shared/seed-data';
import { evidenceScreenshot } from './shared/evidence-helpers';

test.use({ storageState: authStatePath('owner') });

test('find unfinished work and call the technician @pr-evidence', async ({
  page, context, baseURL, gotoDashboard, assertHealthyShell,
}) => {
  const host = new URL(baseURL ?? 'http://localhost:8080').hostname;
  test.skip(!['localhost', '127.0.0.1'].includes(host), 'Only the isolated seed shop');
  await pinContextToOrg(context, apexOrgId);
  const queue = page.getByRole('region', { name: 'Work order follow-ups' });
  const review = queue.getByRole('button', { name: 'Review follow-ups' });
  const repair = queue.getByRole('link', { name: 'Oil Change - CAT 320 Excavator', exact: true });
  await gotoDashboard('/dashboard/work-orders?view=list&status=completed');
  await expect(review).toBeVisible();
  await evidenceScreenshot(page, '01-review', { target: review });
  await review.click();
  await expect(queue.getByRole('list')).toBeVisible();
  const next = queue.getByRole('button', { name: 'Next follow-up page' });
  let current = 1;
  while (!(await repair.isVisible()) && await next.isVisible() && await next.isEnabled()) {
    await next.click();
    current += 1;
    await expect(queue.getByRole('navigation', { name: 'Follow-up pages' })).toContainText('Page ' + current + ' of ');
  }
  await expect(repair).toContainText('Check progress');
  await expect(repair).toContainText('Tom Technician');
  await expect(repair).toContainText('In progress');
  await evidenceScreenshot(page, '02-technician', { target: repair });
  const check = queue.getByRole('button', { name: /Set next check for Oil Change - CAT 320 Excavator/ });
  await check.click();
  const input = queue.getByLabel(/^Next check \(/);
  const save = queue.getByRole('button', { name: 'Save check' });
  await expect(save).toBeDisabled();
  await input.fill((new Date().getFullYear() + 1) + '-01-07T10:00');
  await expect(save).toBeEnabled();
  await evidenceScreenshot(page, '03-private-check', { target: save });
  await queue.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(check).toBeFocused();
  await page.reload();
  await expect(repair).toBeVisible();
  const params = new URL(page.url()).searchParams;
  expect(params.get('status')).toBe('completed');
  expect(params.get('followUp')).toBe(String(current));
  await assertHealthyShell();
});
