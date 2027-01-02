import { expect, test } from '../user/fixtures/equipqr-test';
import { evidencePause, evidenceScreenshot } from './shared/evidence-helpers';

test('find help from the current page and return to the same queue @pr-evidence', async ({
  page, gotoDashboard, assertHealthyShell,
}) => {
  await gotoDashboard('/work-orders');
  await assertHealthyShell();
  const guidance = page.locator('main summary').filter({ hasText: 'Videos' });
  await expect(guidance).toContainText('Managers review requests');
  await expect(page.getByTestId('create-work-order-button')).toBeVisible();
  await evidencePause(page, 500);
  await evidenceScreenshot(page, '01-queue-purpose', { target: guidance.getByText('Videos', { exact: true }) });
  await guidance.focus();
  await page.keyboard.press('Enter');
  const guides = page.getByRole('navigation', { name: 'Video guides for this page' });
  const track = guides.getByRole('link', { name: 'Track a service request' });
  await expect(guides.getByRole('link', { name: 'Take a service call' }))
    .toHaveAttribute('href', '/dashboard/support?guide=work-orders%2Ftake-a-service-call');
  await expect(track).toBeVisible();
  await evidencePause(page, 450);
  await evidenceScreenshot(page, '02-task-links', { target: track });

  const queue = page.url();
  await track.click();
  await expect(page).toHaveURL(/\/dashboard\/support\?guide=work-orders%2Ftrack-a-service-request/);
  await expect(page.getByRole('heading', { name: 'Video tutorials' })).toBeVisible();
  const video = page.locator('main video');
  await expect(video).toBeVisible();
  await expect(video).toHaveAttribute('aria-label', /track a service request/i);
  await video.evaluate(async (node: HTMLVideoElement) => {
    node.muted = true;
    await node.play();
  });
  await expect.poll(() => video.evaluate((node: HTMLVideoElement) => node.currentTime)).toBeGreaterThan(1);
  await evidencePause(page, 1400);
  await evidenceScreenshot(page, '03-selected-guide', { target: video });
  await page.goBack();
  await expect(page).toHaveURL(queue);
  await expect(guidance).toBeVisible();
  await expect(guides).toBeHidden();
  await evidencePause(page, 550);
});
