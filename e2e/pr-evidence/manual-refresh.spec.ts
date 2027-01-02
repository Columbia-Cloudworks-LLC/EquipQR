import { test, expect } from '../user/fixtures/equipqr-test';
import { evidencePause, evidenceScreenshot } from './shared/evidence-helpers';

test('the open manual library picks up a new machine for review @pr-evidence', async ({ gotoDashboard, page }) => {
  await gotoDashboard('/dashboard/equipment');

  // Simulate a second user's insert without changing anyone's local seed data.
  // Serve the same fleet to the small change check and the full catalog.
  const model = { make: 'Caterpillar', model: '320 GC' };
  const first = { ...model, id: 'a', name: 'Excavator 01', serial: 'EX-001', team: 'North', teamId: 'north' };
  const machines = [first];
  const name = '320 GC excavator service manual';
  const manual = {
    id: 'service', name, category: 'manual', models: [model], automatic: false, revision: 1,
    assignments: { a: false }, driveId: null,
    versions: [{ version: 1, path: 'service.pdf', hash: null, created: '2026-01-01', size: 4096 }],
  };
  await page.route('**/rest/v1/rpc/equipment_manuals', route =>
    route.fulfill({ json: { documents: [manual], machines } }));
  await page.route('**/rest/v1/equipment?*', route => {
    const params = new URL(route.request().url()).searchParams;
    if (params.get('select') !== 'id,updated_at') return route.continue();
    return route.fulfill({
      headers: { 'Content-Range': `0-0/${machines.length}`, 'Access-Control-Expose-Headers': 'Content-Range' },
      json: [{ id: machines.at(-1)?.id, updated_at: '2026-01-01' }],
    });
  });

  await page.getByRole('button', { name: 'Manual library' }).click();
  const library = page.getByRole('dialog', { name: 'Manual library' });
  const review = library.getByLabel('Needs assignment review');
  await library.getByLabel('Search manual library').fill('320 GC');
  await expect(library.getByText(name)).toBeVisible();
  await evidenceScreenshot(page, '01-existing-manual', { target: review });
  await evidencePause(page, 1000);
  await review.check();
  await expect(library.getByText('No matching manuals.')).toBeVisible();
  await evidenceScreenshot(page, '02-awaiting-matches', { target: review });
  machines.push({ ...first, id: 'b', name: 'Excavator 02', serial: 'EX-002' });

  const suggestion = library.getByText('1 suggested match');
  await expect(suggestion).toBeVisible({ timeout: 10000 });
  await expect(review).toBeChecked();
  await expect(library.getByLabel('Search manual library')).toHaveValue('320 GC');
  await evidenceScreenshot(page, '03-new-suggestion', { target: suggestion });
  await evidencePause(page, 1800);
});
