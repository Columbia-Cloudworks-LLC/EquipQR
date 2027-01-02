import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, waitFor } from '@testing-library/react';
import type { SpeedInsightsProps } from '@vercel/speed-insights';
import { CookieConsentProvider } from '@/contexts/CookieConsentContext';
import {
  describeTelemetryProviders,
  getTelemetryConsentDecision,
  isSpeedInsightsEnabled,
  setTelemetryConsentDecision,
  TELEMETRY_CONSENT_SCOPE_STORAGE_KEY,
  TELEMETRY_CONSENT_STORAGE_KEY,
} from '@/lib/telemetryConsent';
import { SpeedInsightsTelemetry } from './SpeedInsightsTelemetry';

const inject = vi.hoisted(() => vi.fn<(props: SpeedInsightsProps) => void>());
vi.mock('@vercel/speed-insights', () => ({ injectSpeedInsights: inject }));

async function mount() {
  render(<CookieConsentProvider><SpeedInsightsTelemetry /></CookieConsentProvider>);
  await vi.dynamicImportSettled();
}

describe('Vercel Speed Insights', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_DEPLOY_ENV', 'production');
    vi.stubEnv('VITE_CLARITY_PROJECT_ID', '');
    vi.stubEnv('VITE_GA_MEASUREMENT_ID', '');
    vi.stubGlobal('location', new URL('https://equipqr.app/'));
    localStorage.clear();
    inject.mockClear();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it('requires a production build served on the production origin', () => {
    expect(isSpeedInsightsEnabled()).toBe(true);
    vi.stubEnv('VITE_DEPLOY_ENV', 'preview');
    expect(isSpeedInsightsEnabled()).toBe(false);
    vi.stubEnv('VITE_DEPLOY_ENV', 'production');
    vi.stubGlobal('location', new URL('https://preview.equipqr.app/'));
    expect(isSpeedInsightsEnabled()).toBe(false);
  });

  it('requires a new choice for old approvals and honors refusals', async () => {
    localStorage.setItem(TELEMETRY_CONSENT_STORAGE_KEY, 'accepted');
    localStorage.setItem(TELEMETRY_CONSENT_SCOPE_STORAGE_KEY, 'clarity,ga');
    expect(getTelemetryConsentDecision()).toBeNull();
    expect(describeTelemetryProviders()).toContain('Vercel Speed Insights');
    await mount();
    expect(inject).not.toHaveBeenCalled();
    localStorage.setItem(TELEMETRY_CONSENT_STORAGE_KEY, 'rejected');
    expect(getTelemetryConsentDecision()).toBe('rejected');
  });

  it.each(['/auth', '/invitation/token', '/qr/asset', '/dashboard/equipment/123',
    '/?code=secret', '/#access_token=secret', '/unlisted'])('never loads on %s', async (path) => {
    vi.stubGlobal('location', new URL(path, 'https://equipqr.app/'));
    setTelemetryConsentDecision('accepted');
    await mount();
    expect(inject).not.toHaveBeenCalled();
  });

  it('samples eligible pages at 25% and rechecks navigation and withdrawal at send time', async () => {
    setTelemetryConsentDecision('accepted');
    await mount();
    await waitFor(() => expect(inject).toHaveBeenCalledTimes(1));
    const { sampleRate, beforeSend } = inject.mock.calls[0][0];
    expect(sampleRate).toBe(0.25);
    const event = { type: 'vital' as const, url: 'https://equipqr.app/dashboard' };
    expect(beforeSend?.(event)).toEqual(event);
    for (const url of ['invalid', 'https://other.example/', event.url + '/equipment/123',
      event.url + '?q=value', event.url + '#secret']) {
      expect(beforeSend?.({ ...event, url })).toBeNull();
    }
    expect(beforeSend?.({ ...event, route: '/invitation/token' })).toBeNull();
    vi.stubGlobal('location', new URL('https://equipqr.app/auth'));
    expect(beforeSend?.(event)).toBeNull();
    vi.stubGlobal('location', new URL('https://equipqr.app/dashboard'));
    setTelemetryConsentDecision('rejected');
    expect(beforeSend?.(event)).toBeNull();
  });
});
