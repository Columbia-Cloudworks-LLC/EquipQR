import { test, expect } from '../user/fixtures/equipqr-test';
import { pinContextToOrg } from '../user/shared/auth-helpers';
import { authStatePath, apexOrgId } from '../user/shared/seed-data';
import { evidencePause, evidenceScreenshot } from './shared/evidence-helpers';

test.use({ storageState: authStatePath('owner') });

test('review holds and set up a shop check @pr-evidence', async ({
  page, context, baseURL, gotoDashboard, assertHealthyShell,
}) => {
  const host = new URL(baseURL ?? 'http://localhost:8080').hostname;
  test.skip(!['localhost', '127.0.0.1'].includes(host), 'Only the isolated seed shop');
  await pinContextToOrg(context, apexOrgId);
  const queue = page.getByRole('region', { name: 'Work order follow-ups' });
  const review = queue.getByRole('button', { name: 'Review follow-ups' });
  const held = queue.getByRole('link', { name: 'Light Tower Bulb Replacement' });
  const openHeldPage = async () => {
    await review.click();
    await expect(queue.getByRole('list')).toBeVisible();
    const next = queue.getByRole('button', { name: 'Next follow-up page' });
    let current = 1;
    while (!(await held.isVisible()) && await next.isVisible() && await next.isEnabled()) {
      await next.click();
      current += 1;
      await expect(queue.getByRole('navigation', { name: 'Follow-up pages' }))
        .toContainText('Page ' + current + ' of ');
    }
    await expect(held).toContainText('On hold');
    return String(current);
  };

  await gotoDashboard('/dashboard');
  await expect(review).toBeVisible();
  await evidencePause(page, 700);
  await evidenceScreenshot(page, '01-home', { target: review });
  const homePage = await openHeldPage();
  const check = queue.getByRole('button', { name: /Set next check for Light Tower Bulb Replacement/ });
  await evidenceScreenshot(page, '02-queue', { target: check });
  await check.click();
  const input = queue.getByLabel(/^Next check \(/);
  const save = queue.getByRole('button', { name: 'Save check' });
  await expect(save).toBeDisabled();
  await input.fill('2020-01-05T10:00');
  await expect(save).toBeDisabled();
  await input.fill((new Date().getFullYear() + 1) + '-01-05T10:00');
  await expect(save).toBeEnabled();
  await evidencePause(page, 850);
  await evidenceScreenshot(page, '03-private-check', { target: save });
  await queue.getByRole('button', { name: 'Cancel', exact: true }).click();
  await held.click();
  const updates = page.getByRole('region', { name: 'Request updates' });
  const post = updates.getByRole('button', { name: 'Post shop update' });
  await expect(post).toBeVisible();
  await post.click();
  const waiting = updates.getByRole('button', { name: 'Waiting for a part' });
  await waiting.click();
  await evidenceScreenshot(page, '04-parts-update', { target: waiting });
  await page.goBack();
  await expect(held).toBeVisible();
  expect(new URL(page.url()).searchParams.get('followUp')).toBe(homePage);
  await gotoDashboard('/dashboard/work-orders?view=list&status=completed&date=overdue');
  const filteredPage = await openHeldPage();
  await page.reload();
  await expect(held).toBeVisible();
  const params = new URL(page.url()).searchParams;
  expect(params.get('followUp')).toBe(filteredPage);
  expect(params.get('status')).toBe('completed');
  expect(params.get('date')).toBe('overdue');
  await evidencePause(page, 800);
  await evidenceScreenshot(page, '05-work-orders', { target: held });
  await assertHealthyShell();
});
