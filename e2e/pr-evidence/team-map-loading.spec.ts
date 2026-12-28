import { test, expect } from '../user/fixtures/equipqr-test';
import { pinContextToApex } from '../user/shared/auth-helpers';
import { seedTeams } from '../user/shared/seed-data';
import { evidencePause, evidenceScreenshot } from './shared/evidence-helpers';

test('Team Details uses a single Maps loader and offers a retry @pr-evidence', async ({
  page,
  gotoDashboard,
  assertHealthyShell,
}) => {
  await pinContextToApex(page.context());
  let keyRequests = 0;
  let scriptRequests = 0;
  await page.route('**/functions/v1/public-google-maps-key', async (route) => {
    if (route.request().method() === 'POST') keyRequests++;
    await route.fulfill({ json: { key: 'local-test', mapId: 'test-map' } });
  });

  // Hold the first script open so a competing loader cannot win by finishing first.
  let releaseScript!: () => void;
  const pending = new Promise<void>((resolve) => { releaseScript = resolve; });
  await page.route('https://maps.googleapis.com/maps/api/js?*', async (route) => {
    scriptRequests++;
    await pending;
    await route.abort('failed');
  });

  await gotoDashboard(`/teams/${seedTeams.apexHeavyEquipment.id}`);
  await assertHealthyShell();
  const edit = page.getByRole('button', { name: 'Edit team location' });
  await expect(edit).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => scriptRequests).toBeGreaterThan(0);
  try {
    const loading = page.getByRole('status').filter({ hasText: 'Loading map' });
    await expect(loading).toBeVisible();
    await evidenceScreenshot(page, '01-team-map-loading', { target: loading });
    await evidencePause(page, 900);
    expect(keyRequests).toBe(1);
    expect(scriptRequests).toBe(1);
  } finally {
    releaseScript();
  }

  const retry = page.getByRole('button', { name: 'Retry', exact: true });
  await expect(retry).toBeVisible();
  await expect(page.getByTitle('Open in Google Maps').first()).toBeVisible();
  await evidenceScreenshot(page, '02-team-map-retry', { target: retry });
  await evidencePause(page, 900);
  await retry.click();
  await expect.poll(() => scriptRequests).toBe(2);
  await expect(retry).toBeVisible();
  await expect(edit).toBeEnabled();
  await evidencePause(page, 800);
});
