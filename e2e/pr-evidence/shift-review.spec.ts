import { test, expect } from '../user/fixtures/equipqr-test';
import { pinContextToApex } from '../user/shared/auth-helpers';
import { apexOrgId } from '../user/shared/seed-data';
import { evidencePause, evidenceScreenshot } from './shared/evidence-helpers';

test('returning dispatchers can find work outside yesterday’s team @pr-evidence', async ({
  page, context, gotoDashboard, assertHealthyShell, baseURL,
}) => {
  const host = new URL(baseURL ?? 'http://localhost:8080').hostname;
  test.skip(!['localhost', '127.0.0.1'].includes(host), 'Local seeded teams only');
  await pinContextToApex(context);

  // The seeded fleet has submitted work outside Site Operations. Start a fresh
  // visit with that team saved, just as the office left it at closing time.
  const team = '880e8400-e29b-41d4-a716-446655440001';
  const key = 'equipqr:selectedTeamId:' + apexOrgId;
  const selected = () => page.evaluate(k => localStorage.getItem(k), key);
  await context.addInitScript(({ team, key }) => {
    if (sessionStorage.getItem('test-shift-start')) return;
    localStorage.setItem(key, team);
    localStorage.setItem('equipqr:work-orders-view-mode', 'calendar');
    sessionStorage.setItem('test-shift-start', '1');
  }, { team, key });
  await gotoDashboard('/dashboard');
  const entry = page.getByRole('link', { name: 'Review oldest first' });
  await expect(entry).toBeVisible();
  await expect.poll(selected).toBe(team);
  await evidencePause(page, 850);
  await evidenceScreenshot(page, '01-shift-start', { target: entry });

  const review = page.getByRole('region', { name: 'Submitted requests' });
  const first = review.getByText('Submitted', { exact: true }).first();
  const verifyReview = async () => {
    await expect(first).toBeVisible();
    await expect(page.getByRole('button', { name: 'Clear review' })).toBeVisible();
    await expect.poll(selected).toBeNull();
    const params = new URL(page.url()).searchParams;
    expect(params.get('team')).toBe('all');
    expect(params.get('status')).toBe('submitted');
    expect(params.get('sort')).toBe('created:asc');
    expect(params.get('view')).toBe('list');
    expect(params.get('review')).toBe('submitted');
  };
  await entry.click();
  await verifyReview();
  await page.reload();
  await verifyReview();
  await evidencePause(page, 800);
  await evidenceScreenshot(page, '02-oldest-first', { target: first });

  // A dispatcher can also start on a filtered Work Orders page.
  await gotoDashboard('/dashboard/work-orders?view=list&status=completed&team=' + team);
  await expect.poll(selected).toBe(team);
  const crossTeam = page.getByRole('button', { name: 'Review all teams' });
  await expect(crossTeam).toBeVisible();
  await evidencePause(page, 800);
  await evidenceScreenshot(page, '03-other-team', { target: crossTeam });
  await crossTeam.click();
  await verifyReview();
  await evidencePause(page, 900);
  await assertHealthyShell();
});
