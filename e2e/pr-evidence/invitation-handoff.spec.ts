import { test, expect, quickLogin } from '../user/fixtures/equipqr-test';
import { ensureCookieConsentAccepted } from '../user/shared/auth-helpers';
import { evidenceScreenshot, evidencePause } from './shared/evidence-helpers';

test.use({ storageState: { cookies: [], origins: [] } });

// Use a fresh local seed or restore the pending invite with resetPendingApexInviteFixture.
test('accepting from an existing workspace opens the invited organization @pr-evidence', async ({
  page, baseURL, assertHealthyShell,
}) => {
  if (new URL(baseURL ?? '').hostname !== 'localhost') throw new Error('Use the local dev stack');
  await quickLogin(page, 'pendingInvitee');
  await ensureCookieConsentAccepted(page);
  const current = page.getByRole('button', { name: /Switch organization \(current:/ }).first();
  await expect(current).toHaveAccessibleName(/Invitee Personal Workspace/);
  const review = page.getByRole('link', { name: 'Review invitation to Apex Construction Company' });
  await expect(review).toBeVisible();
  await evidenceScreenshot(page, '01-pending-invitation', { target: review });
  await evidencePause(page, 1200);
  await review.click();

  const accept = page.getByRole('button', { name: 'Accept Invitation', exact: true });
  await expect(accept).toBeVisible();
  await evidenceScreenshot(page, '02-review-invitation', { target: accept });
  await evidencePause(page, 1200);
  await accept.click();

  await expect(page).toHaveURL(/\/dashboard\/?$/);
  await expect(current).toHaveAccessibleName(/Apex Construction Company/);
  await expect(page.getByRole('heading', { name: 'Dashboard', exact: true }).first()).toBeVisible();
  await expect(review).toHaveCount(0);
  await evidenceScreenshot(page, '03-joined-workspace', { target: current });
  await evidencePause(page, 1500);
  await page.reload();
  await expect(current).toHaveAccessibleName(/Apex Construction Company/);
  await expect(review).toHaveCount(0);
  await assertHealthyShell();
});
