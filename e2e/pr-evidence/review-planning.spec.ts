import { test, expect } from '../user/fixtures/equipqr-test';
import { pinContextToOrg } from '../user/shared/auth-helpers';
import { authStatePath, metroOrgId } from '../user/shared/seed-data';
import { evidencePause, evidenceScreenshot } from './shared/evidence-helpers';

test.use({ storageState: authStatePath('metroOwner') });

test('find accepted and assigned work missing a plan @pr-evidence', async ({
  page, context, baseURL, gotoDashboard, assertHealthyShell,
}) => {
  const host = new URL(baseURL ?? 'http://localhost:8080').hostname;
  test.skip(!['localhost', '127.0.0.1'].includes(host), 'Local seeded team only');
  await pinContextToOrg(context, metroOrgId);
  const queue = page.getByRole('region', { name: 'Work needing planning' });
  const review = queue.getByRole('button', { name: 'Review planning' });
  const lift = queue.getByRole('link', { name: 'Scissor Lift Hydraulic Repair' });
  const skid = queue.getByRole('link', { name: 'Pre-Rental Inspection - Skid Steer' });

  await gotoDashboard('/dashboard');
  await expect(review).toBeVisible();
  await evidencePause(page, 900);
  await evidenceScreenshot(page, '01-home', { target: review });
  await review.click();
  await expect(lift).toContainText('Needs assignee');
  await expect(lift).toContainText('Needs visit');
  await expect(skid).toContainText('Needs visit');
  await expect(skid).not.toContainText('Needs assignee');
  await evidencePause(page, 800);
  await evidenceScreenshot(page, '02-planning', { target: skid });

  // Reading a detail leaves the missing work in the planning list.
  await skid.click();
  const updates = page.getByRole('region', { name: 'Request updates' });
  const post = updates.getByRole('button', { name: 'Post shop update' });
  await expect(post).toBeVisible();
  await evidenceScreenshot(page, '03-confirm-a-visit', { target: post });
  await post.click();
  await updates.getByRole('button', { name: 'Work scheduled' }).click();
  await expect(updates.getByRole('button', { name: 'Share update' })).toBeDisabled();
  await evidencePause(page, 650);
  await evidenceScreenshot(page, '04-visit-time', { target: updates.getByLabel(/Scheduled start/) });
  await page.goBack();
  await expect(skid).toBeVisible();
  await expect(lift).toBeVisible();

  await gotoDashboard('/dashboard/work-orders?view=list&status=completed');
  await review.click();
  await expect(lift).toBeVisible();
  await expect(skid).toBeVisible();
  await page.reload();
  await expect(lift).toBeVisible();
  await expect(skid).toBeVisible();
  expect(new URL(page.url()).searchParams.get('status')).toBe('completed');
  await evidencePause(page, 750);
  await evidenceScreenshot(page, '05-work-orders', { target: lift });
  await assertHealthyShell();
});
