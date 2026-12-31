import { test, expect } from '../user/fixtures/equipqr-test';
import { evidencePause, evidenceScreenshot } from './shared/evidence-helpers';

test.describe('Two-container receiving @pr-evidence', () => {
  test('verifies a lot before allocating stock for use and sale', async ({ gotoDashboard, page }) => {
    const button = (name: string) => page.getByRole('button', { name, exact: true });
    const fill = (label: string, value: string) => page.getByLabel(label, { exact: true }).fill(value);
    const sku = 'FLT-' + String(Date.now()).slice(-6);

    await gotoDashboard('/dashboard/inventory/receiving');
    await button('New receipt').click();
    await fill('Receipt name', 'Winter shipment');
    await button('Create receipt').click();
    await fill('Bin code', 'A-02');
    await button('Register bin').click();
    await expect(page.getByText(/A-02/).first()).toBeVisible();

    await button('Manifest').click();
    await fill('Manifest', [
      'source,tag,bin,sku,name,expected,quantity,pack,measure,condition',
      'C1,C1-001,A-02,' + sku + ',Hydraulic return filter,12,2,6,each,sealed',
      'C2,C2-001,A-02,,Hose assembly,3,2,1,each,opened',
      'C2,C2-002,A-02,,Unidentified casting,,1,1,each,untested',
    ].join('\n'));
    await evidenceScreenshot(page, '01-manifest', { target: button('Import 3 ready rows') });
    await evidencePause(page, 650);
    await button('Import 3 ready rows').click();
    await expect(page.getByText('Already received')).toHaveCount(3);

    await button('Lots').click();
    await button('Label').first().click();
    const label = page.url() + '&copy=1';
    const download = page.waitForEvent('download');
    await button('Print 1 lot to PDF').click();
    expect((await download).suggestedFilename()).toMatch(/\.pdf$/);
    await button('Applied').click();
    await fill('Lot QR link', label);
    await fill('Bin code', 'B-01');
    await expect(button('Verify C1-001')).toBeDisabled();
    await expect(page.getByText(/Wrong bin/)).toBeVisible();
    await evidencePause(page, 550);
    await fill('Bin code', 'A-02');
    await evidenceScreenshot(page, '02-verify-location', { target: button('Verify C1-001') });
    await button('Verify C1-001').click();

    await button('Lots').click();
    await button('Review').first().click();
    await fill('General shop stock', '4');
    await fill('Propose for sale', '8');
    await fill('Inspection / tester / results', 'Pass · intact packaging');
    await fill('Decision reason and next action', 'Keep four filters for service. List the surplus as a bundle.');
    await fill('Reviewer or next owner', 'Parts desk');
    await fill('Equipment, work order or shop need', 'Scheduled excavator service');
    await fill('Replacement cost per stock unit ($)', '18.40');
    await page.getByText(/Create a new catalog item using this SKU/).click();
    await fill('Sold comparable / source', 'Sample sale of eight sealed filters');
    await fill('Comparison date', '2026-10-01');
    await fill('Expected sale ($)', '110');
    await fill('Fees ($)', '10');
    await fill('Seller shipping ($)', '15');
    await fill('Packing ($)', '3');
    await fill('Labor ($)', '2');
    await evidenceScreenshot(page, '03-approve', { target: button('Approve allocation') });
    page.once('dialog', (dialog) => dialog.accept());
    await button('Approve allocation').click();
    await expect(button('Download listing draft')).toBeVisible();
    await button('Report').click();
    await expect(page.getByText(/15 ea counted/)).toBeVisible();
    await expect(page.getByText('$73.60')).toBeVisible();
    await expect(page.getByText('$80.00')).toBeVisible();
    await evidenceScreenshot(page, '04-owner-report', { target: button('Download owner CSV') });
    await evidencePause(page, 1200);
  });
});
