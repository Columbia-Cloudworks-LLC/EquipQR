// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  getTelemetryConsentDecision,
  setTelemetryConsentDecision,
  TELEMETRY_CONSENT_SCOPE_STORAGE_KEY,
  TELEMETRY_CONSENT_STORAGE_KEY,
} from './telemetryConsent';

describe('Changes to analytics providers', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    localStorage.clear();
  });

  it.each(['accepted', 'rejected'] as const)('never broadens prior consent on a failed %s write', choice => {
    vi.stubEnv('VITE_CLARITY_PROJECT_ID', 'abc123');
    vi.stubEnv('VITE_GA_MEASUREMENT_ID', 'G-ABC1234567');
    localStorage.setItem(TELEMETRY_CONSENT_STORAGE_KEY, 'accepted');
    localStorage.setItem(TELEMETRY_CONSENT_SCOPE_STORAGE_KEY, 'clarity');
    expect(getTelemetryConsentDecision()).toBeNull();
    const set = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
      if (key === TELEMETRY_CONSENT_STORAGE_KEY && value === choice) throw new Error('quota');
      set.call(this, key, value);
    });
    expect(setTelemetryConsentDecision(choice)).toBe(false);
    expect(getTelemetryConsentDecision()).not.toBe('accepted');
  });
});
