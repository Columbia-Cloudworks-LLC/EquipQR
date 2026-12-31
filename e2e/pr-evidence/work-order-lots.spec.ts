import { test, expect } from '../user/fixtures/equipqr-test';
import { authStatePath, seedInventory, seedWorkOrders } from '../user/shared/seed-data';
import { evidencePause, evidenceScreenshot } from './shared/evidence-helpers';

const part = seedInventory.lowStockFilter;
const bin = 'B2-' + String(Date.now()).slice(-6);
const tag = 'REBIN';

// The seeded filters have an opening balance. Add a second source through
// Receiving so the recording demonstrates a real choice between two shelves.
test.beforeAll(async ({ browser, baseURL }) => {
  if (!baseURL || !['localhost', '127.0.0.1'].includes(new URL(baseURL).hostname))
    throw Error('Local fixtures only');
  const setup = await browser.newPage({ baseURL, storageState: authStatePath('owner') });
  try {
    const button = (name: string) => setup.getByRole('button', { name, exact: true });
    const field = (name: string) => setup.getByLabel(name, { exact: true });
    await setup.goto('/dashboard/inventory/receiving');
    await button('New receipt').click();
    await field('Receipt name').fill('Shop filters · ' + bin);
    await button('Create receipt').click();
    await field('Bin code').fill(bin);
    await button('Register bin').click();
    await expect(button('Refresh')).toBeEnabled();
    await button('Manifest').click();
    await field('Manifest').fill(
      'source,tag,bin,sku,name,quantity,condition,delivery\nC1,' +
        tag +
        ',' +
        bin +
        ',' +
        part.sku +
        ',' +
        part.name +
        ',2,sealed,' +
        bin
    );
    await expect(setup.getByText('Draft saved', { exact: true })).toBeVisible();
    await button('Link unique exact matches').click();
    await button('Import 1 ready row').click();
    await expect(setup.getByText(/1 received · 0 need review/)).toBeVisible();
    await expect(setup.getByText('Draft saved', { exact: true })).toBeVisible();
    await button('Decisions').click();
    await button('Select 1 eligible').click();
    await field('Inspection result').fill('Sealed');
    await field('Equipment fit or general use').fill('CAT 320');
    await field('Reason for keeping').fill('Service stock');
    await setup.getByLabel(/I checked every selected part/).check();
    await button('Approve 1 lots for shop').click();
    await expect(setup.getByText(/1 approved · verify final labels/)).toBeVisible();
    await button('Labels').click();
    await button('Select final labels (1)').click();
    await Promise.all([setup.waitForEvent('download'), button('Print 1 lot to PDF').click()]);
    await expect(button('Refresh')).toBeEnabled();
    await button('Lots').click();
    await field('Find a lot, marking, tote or bin').fill(tag);
    await button('Label').click();
    const scan = field('Scan bin or placed sticker');
    await scan.fill(bin);
    await scan.press('Enter');
    await scan.fill(setup.url() + '&copy=1');
    await scan.press('Enter');
    await expect(setup.getByText(/Verified REBIN/).first()).toBeVisible();
  } finally {
    await setup.close();
  }
});

test('issue from one shelf and undo a mistaken charge @pr-evidence', async ({ page, gotoDashboard }) => {
  const button = (name: string) => page.getByRole('button', { name, exact: true }).first();
  await gotoDashboard('/dashboard/work-orders/' + seedWorkOrders.oilChange.id);
  await button('Add Cost Item').click();
  await button('Add from Inventory').click();
  const dialog = page.getByRole('dialog').last();
  await dialog.getByLabel('Search inventory parts').fill(part.sku);
  await dialog.getByRole('radio', { name: new RegExp(part.name) }).click();
  const source = dialog.getByLabel('Take from ' + bin + ' · ' + tag, { exact: true });
  await source.fill('2');
  await expect(button('Add to Work Order')).toBeEnabled();
  await evidenceScreenshot(page, '01-select-receipt-bin', { target: source });
  await evidencePause(page, 900);
  await button('Add to Work Order').click();
  const issued = page.getByRole('region', { name: 'Issued stock' });
  await expect(issued).toContainText(bin + ' / ' + tag + ' × 2');
  await button('Save').click();
  await button('Edit costs').click();
  await expect(issued).toContainText(bin + ' / ' + tag + ' × 2');
  await evidenceScreenshot(page, '02-issued-stock', { target: issued });
  await evidencePause(page, 900);
  const remove = button('Remove ' + part.name);
  await remove.click();
  const prompt = page.getByRole('alertdialog');
  await expect(prompt).toContainText(bin + ' / ' + tag + ' × 2');
  await evidenceScreenshot(page, '03-restore-original-lot', { target: prompt });
  await evidencePause(page, 1000);
  await prompt.getByRole('button', { name: 'Delete & Restore Inventory' }).click();
  await button('Save').click();
  await expect(page.getByText('No cost items yet', { exact: true })).toBeVisible();
});
