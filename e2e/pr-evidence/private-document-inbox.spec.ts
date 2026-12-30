import { jsPDF } from 'jspdf';
import { expect, test } from '../user/fixtures/equipqr-test';
import { evidencePause, evidenceScreenshot } from './shared/evidence-helpers';

function sample(serial: string, machine: string) {
  const pdf = new jsPDF({ format: [290, 110], orientation: 'landscape' });
  pdf.setFillColor(22, 52, 70).rect(0, 0, 290, 30, 'F');
  pdf.setTextColor(255).setFontSize(22).text('Equipment warranty', 15, 20);
  pdf.setTextColor(22, 52, 70).setFontSize(17).text(machine, 15, 45);
  pdf.setFontSize(13).text('Serial number   ' + serial, 15, 58);
  pdf.text('Effective date   01/01/2026', 15, 74);
  pdf.text('Expires on        12/31/2027', 15, 86);
  pdf.setTextColor(96).setFontSize(10).text('APEX CONSTRUCTION    /    DEMONSTRATION DOCUMENT', 15, 102);
  return { name: serial + '_warranty.pdf', mimeType: 'application/pdf', buffer: Buffer.from(pdf.output('arraybuffer')) };
}

test.describe('Private documents @pr-evidence', () => {
  test('finds equipment by serial and reads dates before anyone files a copy', async ({ gotoDashboard, page }) => {
    await gotoDashboard('/dashboard/private-evidence');
    const button = (name: string) => page.getByRole('button', { name, exact: true });
    const add = button('Add documents');
    await expect(add).toBeVisible();
    await evidencePause(page, 800);
    await evidenceScreenshot(page, '01-private-documents', { target: add });
    await add.click();
    await expect(button('Keep in Google Drive')).toBeVisible();
    await evidencePause(page, 850);
    await page.getByLabel('Choose private files').setInputFiles([
      sample('CAT320GC2023001', 'CAT 320 Excavator'),
      sample('JD850L2022045', 'John Deere 850L Dozer'),
    ]);
    await expect(button('Matched 2')).toBeVisible();
    await button('Read up to 25 files on this device').click();
    await expect(page.getByText(/expires 2027-12-31/)).toHaveCount(2);
    await button('Select matches').click();
    const save = button('Save for review (2)');
    await expect(save).toBeEnabled();
    await evidencePause(page, 900);
    await evidenceScreenshot(page, '02-suggested-destinations', { target: save });
    await button('Preview').first().click();
    const preview = page.getByLabel('Page 1');
    await expect(page.getByText('Opening PDF…')).toHaveCount(0);
    await expect(preview).toBeVisible();
    await preview.scrollIntoViewIfNeeded();
    await evidencePause(page, 900);
    await evidenceScreenshot(page, '03-original-warranty', { target: preview });
    await evidencePause(page, 1000);
  });
});
