import { jsPDF } from 'jspdf';
import { test, expect } from '../user/fixtures/equipqr-test';
import { seedEquipment } from '../user/shared/seed-data';
import { evidencePause, evidenceScreenshot } from './shared/evidence-helpers';

test('Drive review catches up and two equipment tabs share a PDF transfer @pr-evidence', async ({ page, gotoDashboard }) => {
  const context = page.context();
  const machines = [seedEquipment.cat320, seedEquipment.johnDeereDozer].map(({ id, name }) =>
    ({ id, name, serial: name, make: 'Demo', model: 'Equipment', team: 'North', teamId: 'north' }));
  const name = 'Fleet service manual.pdf';
  const versions = [1, 2].map(version => {
    const doc = new jsPDF();
    doc.text('Fleet service manual, revision ' + version, 20, 24);
    const body = Buffer.from(doc.output('arraybuffer'));
    const file = { id: 'fleet', category: 'manual', name, version, size: body.length,
      driveId: null, path: 'demo/library/v' + version + '.pdf' };
    return { body, file, transfers: 0 };
  });
  let published = versions[0];
  // Simulate a scan followed by another admin's approval. Real pages share
  // the same browser profile, locks and encrypted IndexedDB pins.
  await context.route('**/rest/v1/rpc/equipment_manuals', route => {
    const { p_action: action } = route.request().postDataJSON();
    if (action === 'list') return route.fulfill({ json: [published.file] });
    if (action === 'inbox') return route.fulfill({ json: { name: 'Service manuals', folder: 'demo-folder',
      items: [{ id: 'source', name, mime: 'application/pdf', path: '', parent: 'demo-folder', hash: 'v2', size: versions[1].file.size }],
    } });
    const manual = { ...published.file, driveId: 'source', models: [], automatic: false, revision: published.file.version,
      assignments: Object.fromEntries(machines.map(m => [m.id, false])),
      versions: [{ ...published.file, hash: 'v' + published.file.version, created: '2026-01-01' }] };
    return route.fulfill({ json: { documents: [manual], machines } });
  });
  await context.route(/\/storage\/v1\/object\/(?:authenticated\/)?equipment-manuals\//, route => {
    const version = versions.find(v => route.request().url().endsWith(v.file.path));
    if (!version) return route.abort();
    if (route.request().method() === 'GET') version.transfers++;
    return route.fulfill({ contentType: 'application/pdf', body: version.body });
  });

  await gotoDashboard('/dashboard/equipment');
  const readers = await Promise.all(machines.map(async m => {
    const tab = await context.newPage();
    await tab.goto('/dashboard/equipment/' + m.id, { waitUntil: 'domcontentloaded' });
    await tab.getByRole('button', { name: /^Manuals and documents/ }).first().click({ timeout: 45000 });
    const dialog = tab.getByRole('dialog', { name: 'Manuals and documents', exact: true });
    const status = dialog.getByText(/Service manual · v/);
    return { tab, dialog, status };
  }));
  await Promise.all(readers.map(async ({ dialog, status }) => {
    await dialog.getByRole('button', { name: 'Save offline for 7 days' }).click();
    await expect(status).toContainText(/v1 .*Saved offline/);
  }));
  expect(versions[0].transfers).toBe(1);
  await page.bringToFront();
  await page.getByRole('button', { name: 'Manual library' }).click();
  const library = page.getByRole('dialog', { name: 'Manual library' });
  await library.getByRole('button', { name: 'Drive folder' }).click();
  const review = library.getByRole('button', { name: /^Review / });
  await expect(review).toHaveText('Review 1 file');
  await evidenceScreenshot(page, '01-awaiting-review', { target: review });
  await evidencePause(page, 900);
  published = versions[1];
  await expect(review).toHaveText('Review 0 files', { timeout: 20000 });
  await expect(review).toBeDisabled();
  await evidenceScreenshot(page, '02-approval-reflected', { target: review });
  for (const { status } of readers) await expect(status).toContainText(/v2 .*Saved offline/);
  expect(versions[1].transfers).toBe(1);
  try {
    await context.setOffline(true);
    for (const { dialog, status } of readers) {
      await expect(dialog.getByText(/Saved copies may be out of date/)).toBeVisible();
      await expect(status).toContainText(/v2 .*Saved offline/);
    }
    await evidenceScreenshot(readers[0].tab, '03-saved-on-first', { target: readers[0].status });
    await evidenceScreenshot(readers[1].tab, '04-saved-on-second', { target: readers[1].status });
  } finally {
    await context.setOffline(false);
    await Promise.all(readers.map(r => r.tab.close()));
  }
});
