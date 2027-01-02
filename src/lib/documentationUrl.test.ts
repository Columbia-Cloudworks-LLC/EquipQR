import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  OPERATOR_DAILY_CHECK_INS_DOCS_PATH,
  resolveDocumentationUrl,
  resolveOperatorDailyCheckInsDocsUrl,
  resolveSupportDocsUrl,
  resolveWorkOrderPmManagementDocsUrl,
  WORK_ORDER_PM_MANAGEMENT_DOCS_PATH,
} from './documentationUrl';

describe('resolveDocumentationUrl', () => {
  it('uses the local VitePress dev server in local dev', () => {
    expect(resolveDocumentationUrl({ DEV: true })).toBe('http://localhost:5174');
  });

  it('keeps the branch domain and Vercel preview URLs on preview docs', () => {
    const url = 'https://help-preview.equipqr.app';
    expect(resolveDocumentationUrl({}, 'preview.equipqr.app')).toBe(url);
    expect(resolveDocumentationUrl({ VITE_VERCEL_ENV: 'preview' }, 'equipqr-123.vercel.app')).toBe(url);
    expect(resolveDocumentationUrl({ VITE_VERCEL_ENV: 'preview' }, 'equipqr.app')).toBe('https://equipqr.info');
    expect(resolveDocumentationUrl({}, 'preview.equipqr.app.example.com')).toBe('https://equipqr.info');
    expect(resolveDocumentationUrl({ VITE_DOCUMENTATION_URL: ' https://alt.test ' }, 'preview.equipqr.app'))
      .toBe('https://alt.test');
  });

  it('uses the production docs site outside local dev', () => {
    expect(resolveDocumentationUrl({ DEV: false })).toBe('https://equipqr.info');
  });

  it('allows an explicit documentation URL override', () => {
    expect(
      resolveDocumentationUrl({
        DEV: false,
        VITE_DOCUMENTATION_URL: ' http://localhost:4173 ',
      }),
    ).toBe('http://localhost:4173');
  });
});

describe('preview help links', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('keeps support and deep links on the preview Help Center', () => {
    vi.stubGlobal('location', { hostname: 'preview.equipqr.app' });
    const origin = 'https://help-preview.equipqr.app';
    expect(resolveSupportDocsUrl({})).toBe(origin + '/product');
    expect(resolveOperatorDailyCheckInsDocsUrl({})).toBe(origin + OPERATOR_DAILY_CHECK_INS_DOCS_PATH);
    expect(resolveWorkOrderPmManagementDocsUrl({})).toBe(origin + WORK_ORDER_PM_MANAGEMENT_DOCS_PATH);
  });
});

describe('resolveSupportDocsUrl', () => {
  it('appends /product to the documentation base URL', () => {
    expect(resolveSupportDocsUrl({ DEV: false })).toBe('https://equipqr.info/product');
  });

  it('respects a configured documentation URL override', () => {
    expect(
      resolveSupportDocsUrl({
        DEV: false,
        VITE_DOCUMENTATION_URL: 'http://localhost:4173',
      }),
    ).toBe('http://localhost:4173/product');
  });
});

describe('resolveOperatorDailyCheckInsDocsUrl', () => {
  it('appends the operator daily check-ins guide path in local dev', () => {
    expect(resolveOperatorDailyCheckInsDocsUrl({ DEV: true })).toBe(
      `http://localhost:5174${OPERATOR_DAILY_CHECK_INS_DOCS_PATH}`,
    );
  });

  it('appends the operator daily check-ins guide path in production', () => {
    expect(resolveOperatorDailyCheckInsDocsUrl({ DEV: false })).toBe(
      `https://equipqr.info${OPERATOR_DAILY_CHECK_INS_DOCS_PATH}`,
    );
  });

  it('respects a configured documentation URL override', () => {
    expect(
      resolveOperatorDailyCheckInsDocsUrl({
        DEV: false,
        VITE_DOCUMENTATION_URL: 'http://localhost:4173',
      }),
    ).toBe(`http://localhost:4173${OPERATOR_DAILY_CHECK_INS_DOCS_PATH}`);
  });
});
