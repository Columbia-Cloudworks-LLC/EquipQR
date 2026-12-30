import { test, expect, type Page } from '../fixtures/equipqr-test';
import { newPersonaPage } from '../shared/auth-helpers';

async function requireDeviceNavigation(page: Page) {
  // Wait for a dashboard layout so a slow or broken page cannot silently skip these tests.
  const legacy = page.getByRole('navigation', { name: /^(Main|Primary) navigation$/ }).first();
  await expect(page.locator('.device-shell').or(legacy).first()).toBeVisible();
  await expect(page).toHaveURL(/\/dashboard\//);
  test.skip(await legacy.isVisible(), 'Device navigation is disabled on this dashboard.');
}

async function edit(page: Page, mobile: boolean) {
  if (mobile) await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await page.getByRole('button', { name: mobile ? 'Customize navigation' : 'Customize sidebar' }).click();
  const editor = page.getByRole('dialog');
  await expect(editor.getByText('This device only')).toBeVisible();
  return editor;
}

test('owner previews, discards, saves and resets each layout independently @critical', async ({ page, gotoDashboard }) => {
  await gotoDashboard('/equipment');
  await requireDeviceNavigation(page);
  const mobile = page.getByRole('navigation', { name: 'Bottom navigation' });
  const sidebar = page.getByRole('navigation', { name: 'Sidebar' });
  const phone = await mobile.isVisible();
  const primary = phone ? mobile : sidebar;
  await expect(primary.getByRole('link').first()).toHaveText('Home');
  if (phone) {
    await expect(mobile.getByRole('link')).toHaveText(['Home', 'Work orders', 'Scan', 'Equipment', 'Parts']);
    await page.getByRole('button', { name: 'Menu', exact: true }).click();
    await expect(page.getByRole('navigation', { name: 'More destinations' }).getByRole('link')).toHaveText(['Teams', 'Reports']);
    await page.getByRole('button', { name: 'Close menu' }).click();
  }
  let editor = await edit(page, phone);
  await editor.getByRole('button', { name: 'Move Home down' }).click();
  await editor.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('button', { name: 'Discard' }).click();
  await expect(primary.getByRole('link').first()).toHaveText('Home');

  editor = await edit(page, phone);
  await editor.getByRole('button', { name: 'Move Home down' }).click();
  if (phone) {
    await expect(editor.getByText('Fixed in center')).toBeVisible();
  } else {
    await editor.getByRole('button', { name: 'Reorder links in Forms & checklists' }).click();
    await editor.getByRole('button', { name: 'Move Quick forms up' }).click();
  }
  await editor.getByRole('button', { name: 'Save order' }).click();
  await expect(primary.getByRole('link').first()).toHaveText('Work orders');
  await page.reload();
  await expect(primary.getByRole('link').first()).toHaveText('Work orders');
  if (phone) {
    await expect(mobile.getByRole('link').nth(2)).toHaveText('Scan');
  } else {
    await sidebar.getByRole('button', { name: 'Forms & checklists' }).click();
    await expect(sidebar.getByRole('link')).toHaveText([
      'Work orders', 'Home', 'Equipment', 'Parts', 'Teams', 'Reports', 'PM templates', 'Quick forms', 'Daily check-ins',
    ]);
  }
  const original = page.viewportSize();
  await page.setViewportSize(phone ? { width: 1280, height: 800 } : { width: 390, height: 844 });
  await expect((phone ? sidebar : mobile).getByRole('link').first()).toHaveText('Home');
  if (original) await page.setViewportSize(original);
  editor = await edit(page, phone);
  await editor.getByRole('button', { name: 'Restore default order' }).click();
  await editor.getByRole('button', { name: 'Save order' }).click();
  await expect(primary.getByRole('link').first()).toHaveText('Home');
});

test('technician without Parts gets Teams and no duplicate shortcuts @critical', async ({ browser }) => {
  const { page, context } = await newPersonaPage(browser, 'technician');
  try {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/dashboard/work-orders');
    await requireDeviceNavigation(page);
    await expect(page.getByRole('button', { name: 'Customize sidebar' })).toBeEnabled();
    const sidebar = page.getByRole('navigation', { name: 'Sidebar' });
    await expect(sidebar.getByRole('link')).toHaveText(['Home', 'Work orders', 'Equipment', 'Teams']);
    const editor = await edit(page, false);
    await expect(editor.getByText('Tools')).toHaveCount(0);
    await editor.getByRole('button', { name: 'Cancel' }).click();
    await page.setViewportSize({ width: 375, height: 812 });
    const tabs = page.getByRole('navigation', { name: 'Bottom navigation' });
    await expect(tabs.getByRole('link')).toHaveText(['Home', 'Work orders', 'Scan', 'Equipment', 'Teams']);
    await page.getByRole('button', { name: 'Menu', exact: true }).click();
    await expect(page.locator('#workspace-menu').getByRole('link')).toHaveText(['Settings']);
    await page.getByRole('link', { name: 'Settings', exact: true }).click();
    await expect(page.getByRole('link', { name: 'My access' })).toBeVisible();
    await expect(tabs).toBeVisible();
    await expect(page.getByRole('button', { name: 'Menu', exact: true })).toHaveCount(1);
  } finally {
    await context.close();
  }
});
