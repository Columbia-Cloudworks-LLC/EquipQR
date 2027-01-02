import { jsPDF } from 'jspdf';
import { test, expect } from '../user/fixtures/equipqr-test';
import { seedEquipment } from '../user/shared/seed-data';
import { evidencePause, evidenceScreenshot } from './shared/evidence-helpers';

test('a saved manual updates in place and remains available offline @pr-evidence', async ({ gotoDashboard, page }) => {
  // Simulate a second user publishing a revision and one interrupted transfer.
  // The actual dialog, offline encryption and browser storage run as usual.
  const editions = [1, 2].map(version => {
    const doc = new jsPDF();
    doc.text('Excavator service manual, revision ' + version, 20, 24);
    const body = Buffer.from(doc.output('arraybuffer'));
    const file = {
      id: 'manual-demo', name: '320 GC excavator service manual.pdf', category: 'manual',
      path: 'demo/library/manual-v' + version + '.pdf', driveId: null, version, size: body.length,
    };
    return { file, body };
  });
  let current = editions[0];
  let interrupted = false;
  let release: () => void;
  const transfer = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/rest/v1/rpc/equipment_manuals', route => route.fulfill({ json: [current.file] }));
  await page.route(/\/storage\/v1\/object\/(?:authenticated\/)?equipment-manuals\//, async route => {
    if (interrupted) {
      await transfer;
      return route.fulfill({ status: 503, json: { message: 'Interrupted' } });
    }
    return route.fulfill({ contentType: 'application/pdf', body: current.body });
  });

  await gotoDashboard('/dashboard/equipment/' + seedEquipment.cat320.id);
  await page.getByRole('button', { name: /^Manuals and documents/ }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Manuals and documents', exact: true });
  await dialog.getByRole('button', { name: 'Save offline for 7 days' }).click();
  const status = dialog.getByText(/Service manual · v/);
  await expect(status).toContainText(/v1 .*Saved offline/);
  await evidenceScreenshot(page, '01-saved-manual', { target: status });
  await evidencePause(page, 900);

  current = editions[1];
  interrupted = true;
  await expect(status).toContainText(/v2 .*Offline v1 · Updating offline copy/, { timeout: 16000 });
  await expect(dialog.getByRole('button', { name: /^Download / })).toBeEnabled();
  await evidenceScreenshot(page, '02-downloading-revision', { target: status });
  await evidencePause(page, 1000);
  release!();
  await expect(status).toContainText(/v2 .*Offline v1 · Retrying update/, { timeout: 16000 });
  await evidenceScreenshot(page, '03-interrupted-update', { target: status });
  await evidencePause(page, 900);
  interrupted = false;
  await expect(status).toContainText(/v2 .*Saved offline/, { timeout: 16000 });
  await evidenceScreenshot(page, '04-automatic-replacement', { target: status });
  await evidencePause(page, 1000);
  try {
    await page.context().setOffline(true);
    await expect(dialog.getByText(/Saved copies may be out of date/)).toBeVisible();
    await expect(status).toContainText(/v2 .*Saved offline/);
    await evidenceScreenshot(page, '05-offline-revision', { target: status });
    await evidencePause(page, 1200);
  } finally {
    await page.context().setOffline(false);
  }
});
