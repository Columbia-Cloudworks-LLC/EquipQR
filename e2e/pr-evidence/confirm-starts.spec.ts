import { test, expect } from '../user/fixtures/equipqr-test';
import { pinContextToOrg } from '../user/shared/auth-helpers';
import { authStatePath, metroOrgId } from '../user/shared/seed-data';
import { evidenceScreenshot } from './shared/evidence-helpers';

test.use({ storageState: authStatePath('metroOwner') });

// Use the local Metro inspection after confirming a visit and letting its time
// pass without starting work. The inspection needs no deadline.
test('find an assigned visit with no recorded start @pr-evidence', async ({
  page, context, baseURL, gotoDashboard, assertHealthyShell,
}) => {
  const host = new URL(baseURL ?? 'http://localhost:8080').hostname;
  test.skip(!['localhost', '127.0.0.1'].includes(host), 'Only the isolated seed shop');
  await pinContextToOrg(context, metroOrgId);
  await gotoDashboard('/dashboard/work-orders?view=list&status=completed');
  const queue = page.getByRole('region', { name: 'Work needing planning' });
  const review = queue.getByRole('button', { name: 'Review planning' });
  await expect(review).toBeVisible();
  await expect(queue).toContainText(/starts? to confirm/);
  await evidenceScreenshot(page, '01-starts', { target: review });
  await review.click();
  const job = queue.getByRole('link', { name: 'Pre-Rental Inspection - Skid Steer' });
  await expect(job).toContainText('No start recorded');
  await expect(job).toContainText('Visit time passed');
  await expect(job).toContainText('Mike Mechanic');
  await evidenceScreenshot(page, '02-technician', { target: job });
  await job.click();
  const updates = page.getByRole('region', { name: 'Request updates' });
  const post = updates.getByRole('button', { name: 'Post shop update' });
  await expect(updates).toContainText('Current visit');
  await expect(updates).toContainText('No start recorded');
  await evidenceScreenshot(page, '03-visit', { target: post });
  await post.click();
  await updates.getByRole('button', { name: 'Work scheduled', exact: true }).click();
  await expect(updates.getByRole('button', { name: 'Share update' })).toBeDisabled();
  await evidenceScreenshot(page, '04-rebook', { target: updates.getByLabel(/Scheduled start/) });
  await page.goBack();
  await expect(job).toBeVisible();
  expect(new URL(page.url()).searchParams.get('status')).toBe('completed');
  await assertHealthyShell();
});
