import { test, expect } from '../fixtures/equipqr-test';
import { clickWithDemoCue } from '../shared/page-helpers';

const MOBILE_VIEWPORT = { width: 390, height: 844 };

test.describe('mobile bottom navigation @full', () => {
  test.use({
    viewport: MOBILE_VIEWPORT,
    isMobile: true,
    hasTouch: true,
  });

  const navTargets = [
    { label: 'Dashboard', compact: 'Home', path: '/dashboard' },
    { label: 'Scan QR', compact: 'Scan', path: '/dashboard/scan' },
    { label: 'Equipment', compact: 'Equipment', path: '/dashboard/equipment' },
    { label: 'Inventory', compact: 'Parts', path: '/dashboard/inventory' },
    { label: 'Work Orders', compact: 'Orders', path: '/dashboard/work-orders' },
  ];

  for (const target of navTargets) {
    test(`bottom nav opens ${target.label}`, async ({ page, assertHealthyShell }) => {
      // Start away from the destination so a no-op click cannot pass.
      await page.goto(target.path === '/dashboard' ? '/dashboard/equipment' : '/dashboard');
      await assertHealthyShell();
      const nav = page.getByRole('navigation', { name: 'Primary navigation', exact: true });
      const link = nav.getByRole('link', { name: target.compact, exact: true });
      await expect(link).toHaveAttribute('href', target.path);
      await clickWithDemoCue(link, `Open mobile ${target.label}`);
      await expect(page).toHaveURL(target.path, { timeout: 60_000 });
      await expect(link).toHaveAttribute('aria-current', 'page');

      // Between the small and medium breakpoints, the same links use full labels.
      await page.setViewportSize({ ...MOBILE_VIEWPORT, width: 700 });
      const wide = nav.getByRole('link', { name: target.label, exact: true });
      await expect(wide).toHaveAttribute('href', target.path);
      await expect(wide).toHaveAttribute('aria-current', 'page');
    });
  }
});
