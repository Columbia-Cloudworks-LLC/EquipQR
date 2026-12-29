import fs from 'node:fs';
import { parseEnv } from 'node:util';
import { expect, type Page } from '@playwright/test';
import {
  ensureCookieConsentAccepted,
  gotoDashboardRoute,
  pinContextToApex,
  quickLogin,
} from './auth-helpers';

const GOOGLE_MAPS_KEY_ROUTE = '**/functions/v1/public-google-maps-key';
const ADVANCED_MARKER_TEST_MAP_ID = 'DEMO_MAP_ID';
const FLEET_MAP_ROOT_DATASET_KEY = 'e2eFleetMapRoot';
const FLEET_MAP_ROOT_DATASET_VALUE = 'stable-root';

function readLocalGoogleMapsApiKey(): string {
  const exported = process.env.GOOGLE_MAPS_BROWSER_KEY?.trim();
  if (exported) return exported;

  const readEnv = (file: string): NodeJS.Dict<string> =>
    fs.existsSync(file) ? parseEnv(fs.readFileSync(file, 'utf8')) : {};
  const local = readEnv('.env');
  const edge = readEnv('supabase/functions/.env');
  // Only use browser settings from the Edge environment. Older test setups
  // explicitly supplied GOOGLE_MAPS_API_KEY in the root .env.
  const key = local.GOOGLE_MAPS_BROWSER_KEY?.trim()
    || edge.GOOGLE_MAPS_BROWSER_KEY?.trim()
    || edge.VITE_GOOGLE_MAPS_BROWSER_KEY?.trim()
    || local.GOOGLE_MAPS_API_KEY?.trim();
  if (!key) {
    throw new Error(
      'Fleet map E2E requires a localhost-enabled GOOGLE_MAPS_BROWSER_KEY in the environment, .env or supabase/functions/.env.',
    );
  }
  return key;
}

/**
 * Cloud-agent local stacks currently rely on a hosted branch function for the
 * browser Maps key. Until that path returns a localhost-compatible response,
 * Fleet Map E2E stubs the authenticated key fetch in-browser so the rest of
 * the map interaction remains real.
 */
export async function openFleetMapWithInterceptedMapsKey(page: Page): Promise<void> {
  const googleMapsApiKey = readLocalGoogleMapsApiKey();

  await pinContextToApex(page.context());
  await quickLogin(page, 'owner');
  await ensureCookieConsentAccepted(page);

  await page.route(GOOGLE_MAPS_KEY_ROUTE, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        key: googleMapsApiKey,
        mapId: ADVANCED_MARKER_TEST_MAP_ID,
      }),
    });
  });

  await gotoDashboardRoute(page, '/fleet-map');
  await expect(page.getByRole('button', { name: /fit all markers in view/i })).toBeVisible({
    timeout: 60_000,
  });
  await expect(page.getByTitle('Heavy Equipment Team')).toBeVisible({ timeout: 60_000 });
}

export async function markFleetMapRootAsStable(page: Page): Promise<void> {
  await page.locator('.gm-style').first().evaluate((element, { datasetKey, datasetValue }) => {
    (element as HTMLElement).dataset[datasetKey] = datasetValue;
  }, {
    datasetKey: FLEET_MAP_ROOT_DATASET_KEY,
    datasetValue: FLEET_MAP_ROOT_DATASET_VALUE,
  });
}

export async function closeFleetMapPanelIfOpen(page: Page): Promise<void> {
  const toggle = page.getByRole('button', { name: /^(show|hide) equipment panel$/i });
  await expect(toggle).toBeVisible();
  if (await toggle.getAttribute('aria-expanded') === 'true') {
    await toggle.click();
  }
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
}

export async function expectFleetMapRootToStayMounted(page: Page): Promise<void> {
  await expect(page.locator(`.gm-style[data-${toKebabCase(FLEET_MAP_ROOT_DATASET_KEY)}="${FLEET_MAP_ROOT_DATASET_VALUE}"]`).first()).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.getByText('Loading map...')).toHaveCount(0);
}

function toKebabCase(value: string): string {
  return value.replace(/[A-Z]/g, (segment) => `-${segment.toLowerCase()}`);
}
