import QRCode from 'qrcode';
import { test, expect } from '../user/fixtures/equipqr-test';
import { evidencePause, evidenceScreenshot } from './shared/evidence-helpers';

test.use({ storageState: 'tmp/playwright/auth/metroTech.json' });

test.describe('Parts receiving @pr-evidence', () => {
  test('receives two containers in batches and verifies a destination once per sticker', async ({
    gotoDashboard,
    page,
  }) => {
    const button = (name: string) => page.getByRole('button', { name, exact: true });
    const field = (name: string) => page.getByLabel(name, { exact: true });
    const suffix = String(Date.now()).slice(-7);
    const size = process.env.RECEIVING_VOLUME_TEST === '1' ? 200 : 12;
    await gotoDashboard('/dashboard/inventory/receiving');
    const workspace = page.getByRole('button', { name: /Workspace:|change organization/i }).first();
    await expect(workspace).toBeVisible();
    if (!(await workspace.getAttribute('aria-label'))?.includes('Metro Equipment')) {
      await workspace.click();
      await page
        .getByText(/Metro Equipment/)
        .last()
        .click();
      await expect(workspace).toHaveAccessibleName(/Metro Equipment/);
      await gotoDashboard('/dashboard/inventory/receiving');
    }
    await expect(page.getByText('From unloading to sign-off')).toBeVisible();
    await evidenceScreenshot(page, '01-receive-parts', { target: button('New receipt') });
    await button('New receipt').click();
    await field('Receipt name').fill('Filter shipment ' + suffix);
    await button('Create receipt').click();
    await field('Bin code').fill('RACK-A');
    await button('Register bin').click();
    await expect(page.getByRole('status').filter({ hasText: /Saved at/ })).toBeVisible();
    await button('Manifest').click();
    const scanner = field('Scan number and press Enter');
    await scanner.fill('0007123');
    await scanner.press('Enter');
    await expect(field('barcode row 1')).toHaveValue('0007123');
    await expect(scanner).toBeFocused();
    await button('Undo last entry').click();
    const rows = ['source,tag,bin,sku,name,expected,quantity,pack,measure,condition'];
    for (let i = 1; i <= size; i++) {
      rows.push(
        [
          i % 2 ? 'C1' : 'C2',
          'P' + i,
          'RACK-A',
          'FLT-' + suffix + '-' + i,
          'Return filter ' + i,
          6,
          1,
          6,
          'each',
          'sealed',
        ].join(',')
      );
    }
    await field('Manifest').fill(rows.join('\n'));
    const batches: number[] = [];
    page.on('request', (req) => {
      if (req.method() === 'POST' && req.url().endsWith('/rpc/receive_inventory')) {
        const body = req.postDataJSON();
        if (body.p_action === 'batch') batches.push(body.p_params.rows.length);
      }
    });
    await button('Import ' + size + ' ready rows').click();
    await expect(page.getByText('Already received')).toHaveCount(size, { timeout: 60000 });
    await button('Decisions').click();
    await button('Select ' + size + ' eligible').click();
    await field('Inspection result').fill('Sealed, undamaged packaging');
    await field('Equipment fit or general use').fill('Filter numbers checked against the fleet manual');
    await field('Reason for keeping').fill('Scheduled maintenance');
    await page.getByLabel(/I checked every selected part/).check();
    const approve = button('Approve ' + size + ' lots for shop');
    await evidenceScreenshot(page, '02-review', { target: approve });
    await evidencePause(page, 500);
    await approve.click();
    await expect(page.getByText(/approved · verify final labels/)).toBeVisible({ timeout: 90000 });
    await button('Labels').click();
    await button('Select ' + size + ' matches').click();
    const print = button('Print ' + size + ' lots to PDF');
    await evidenceScreenshot(page, '03-labels', { target: print });
    const download = page.waitForEvent('download', { timeout: 90000 });
    await print.click();
    expect((await download).suggestedFilename()).toMatch(/\.pdf$/);
    expect(batches).toEqual([size, size, size]);
    await button('Lots').click();
    await button('Label').first().click();
    const input = field('Scan bin or placed sticker');
    await input.fill('RACK-A');
    await input.press('Enter');
    // Read an actual QR through the camera and try the same label via a keyboard scanner.
    const code = page.url() + '&copy=1';
    const qr = await QRCode.toDataURL(code, { scale: 8 });
    await page.evaluate(async (src) => {
      const image = new Image();
      image.src = src;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      navigator.mediaDevices.getUserMedia = async () => {
        const stream = canvas.captureStream(10);
        canvas.getContext('2d')?.drawImage(image, 0, 0);
        return stream;
      };
    }, qr);
    await button('Scan barcode or QR').click();
    await expect(page.getByText(/Verified P\d+ · SHOP in RACK-A/)).toBeVisible();
    await evidenceScreenshot(page, '04-placement', { target: input });
    await input.fill(code);
    await input.press('Enter');
    await expect(page.getByText(/Wrong bin, already verified or superseded sticker/)).toBeVisible();
  });
});
