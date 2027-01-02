import { test, expect } from '../user/fixtures/equipqr-test';
import { evidencePause, evidenceScreenshot } from './shared/evidence-helpers';

// Reproduce the external iframe's stacking order without a Google account or files.
// Only replace the provider module on the local Vite server. The app dialog and
// review form use their normal implementation.
const pickerFixture = `
  export const pickerConfigured = true;
  export async function loadPicker() {}
  export function chooseFiles() {
    return new Promise(resolve => {
      const frame = document.createElement('iframe');
      frame.title = 'Local picker fixture';
      frame.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;z-index:1001;border:none;background:#15213780';
      frame.srcdoc = '<style>body{margin:0;display:grid;place-content:center;height:100vh;font:18px system-ui;color:#182735}section{padding:32px;border-radius:14px;background:white;min-width:440px}small{color:#526070}button{font:inherit;background:#eef4ff;border:1px solid #4266a5;color:#1e4280;padding:24px;width:100%;border-radius:8px;cursor:pointer}</style>' +
        '<section><small>Local test fixture</small><h2>Choose a PDF</h2><button>Excavator service manual.pdf</button></section>';
      frame.onload = () => {
        frame.contentDocument.querySelector('button').onclick = () => {
          frame.remove();
          resolve([{ name: 'Excavator service manual.pdf', driveId: 'fixture-excavator-manual' }]);
        };
      };
      document.body.append(frame);
    });
  }
`;

test('manual library yields mouse selection to the picker and restores review @pr-evidence', async ({
  gotoDashboard, page,
}) => {
  await page.route('**/src/features/private-evidence/googlePicker.ts*', route =>
    route.fulfill({ contentType: 'text/javascript', body: pickerFixture }));
  await gotoDashboard('/dashboard/equipment');
  await page.getByRole('button', { name: 'Manual library' }).click();
  const dialog = page.getByRole('dialog', { name: 'Manual library' });
  const button = (name: string) => dialog.getByRole('button', { name, exact: true });
  await button('Add manuals').click();
  await button('Keep in Google Drive').click();
  await button('Google Drive').click();
  const choose = button('Choose from Google Drive');
  await evidenceScreenshot(page, '01-choose-from-drive', { target: choose });
  await evidencePause(page, 900);
  await choose.click();
  const pdf = page.frameLocator('iframe[title="Local picker fixture"]').getByRole('button', { name: /Excavator/ });
  await expect(pdf).toBeVisible();
  await expect(dialog).toBeHidden();
  await evidenceScreenshot(page, '02-unobstructed-picker-fixture');
  await evidencePause(page, 1200);
  await pdf.click();
  const title = dialog.getByLabel('Manual title');
  await expect(title).toHaveValue('Excavator service manual.pdf');
  await evidenceScreenshot(page, '03-review-selection', { target: title });
  await evidencePause(page, 1200);
});
