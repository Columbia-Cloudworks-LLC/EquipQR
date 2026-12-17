const PRODUCTION_DOCUMENTATION_URL = 'https://equipqr.info';
const PREVIEW_DOCUMENTATION_URL = 'https://help-preview.equipqr.app';
const LOCAL_DOCUMENTATION_URL = 'http://localhost:5174';

interface DocumentationUrlEnv {
  readonly DEV?: boolean;
  readonly VITE_VERCEL_ENV?: string;
  readonly VITE_DOCUMENTATION_URL?: string;
}

export function resolveDocumentationUrl(
  env: DocumentationUrlEnv = import.meta.env,
  hostname = globalThis.location?.hostname,
): string {
  const configuredUrl = env.VITE_DOCUMENTATION_URL?.trim();

  if (configuredUrl) {
    return configuredUrl;
  }

  if (env.DEV) return LOCAL_DOCUMENTATION_URL;

  // Keep promoted builds on production docs when served from the production domain.
  if (hostname === 'preview.equipqr.app' ||
      (hostname?.endsWith('.vercel.app') && env.VITE_VERCEL_ENV === 'preview')) {
    return PREVIEW_DOCUMENTATION_URL;
  }
  return PRODUCTION_DOCUMENTATION_URL;
}

/** Canonical EquipQR Help Center root (VitePress `/product/`). */
export function resolveSupportDocsUrl(env: DocumentationUrlEnv = import.meta.env): string {
  const base = resolveDocumentationUrl(env).replace(/\/$/, '');
  return `${base}/product`;
}

/** VitePress path for the Daily Operator Check-Ins guide. */
export const OPERATOR_DAILY_CHECK_INS_DOCS_PATH = '/product/how-to/administration/set-up-operator-daily-check-ins';

export function resolveOperatorDailyCheckInsDocsUrl(
  env: DocumentationUrlEnv = import.meta.env,
): string {
  const base = resolveDocumentationUrl(env).replace(/\/$/, '');
  return `${base}${OPERATOR_DAILY_CHECK_INS_DOCS_PATH}`;
}

/** VitePress path for managing PM templates on active work orders. */
export const WORK_ORDER_PM_MANAGEMENT_DOCS_PATH =
  '/product/how-to/work-orders/manage-pm-template-on-work-order';

export function resolveWorkOrderPmManagementDocsUrl(
  env: DocumentationUrlEnv = import.meta.env,
): string {
  const base = resolveDocumentationUrl(env).replace(/\/$/, '');
  return `${base}${WORK_ORDER_PM_MANAGEMENT_DOCS_PATH}`;
}

export const SUPPORT_DOCS_URL = resolveSupportDocsUrl();
export const OPERATOR_DAILY_CHECK_INS_DOCS_URL = resolveOperatorDailyCheckInsDocsUrl();
export const WORK_ORDER_PM_MANAGEMENT_DOCS_URL = resolveWorkOrderPmManagementDocsUrl();
