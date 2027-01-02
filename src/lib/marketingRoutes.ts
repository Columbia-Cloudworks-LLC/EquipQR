/**
 * Single source of truth for public marketing URLs that are indexable (sitemap + prerender).
 * Keep in sync with `src/App.tsx` public routes.
 * Feature `/features/*` rows are derived from FEATURE_SEO_BY_PATH.
 *
 * Relative imports are required: Vite loads this graph from `vite.config.ts` via Node ESM
 * (`dev/generate-marketing-html.ts`), and `tsx dev/generate-sitemap.ts` does the same.
 * `@/` aliases are Vite/tsconfig.app paths only and fail as `ERR_MODULE_NOT_FOUND` / `UNRESOLVED_IMPORT`.
 */

import { deriveFeatureMarketingRoute } from './featureMarketingDerivation';
import type { MarketingRoute } from './marketingRouteTypes';
import { shopPages } from './shopPages';
import { resolveDocumentTitle } from './resolveDocumentTitle';

export type { MarketingRoute };


const BASE = 'https://equipqr.app';

export function resolveFullDocumentTitle(route: MarketingRoute): string {
  return resolveDocumentTitle(route.title, resolveCanonicalPath(route));
}

export function resolveCanonicalPath(route: MarketingRoute): string {
  const path = route.canonicalPath ?? route.path;
  if (!path.startsWith('/')) {
    throw new Error(`Invalid canonical path for ${route.path}: ${path}`);
  }
  return path;
}

export function resolveCanonicalUrl(route: MarketingRoute): string {
  return `${BASE}${resolveCanonicalPath(route)}`;
}

/**
 * Order matches legacy `dev/generate-sitemap.mjs` (now `dev/generate-sitemap.ts`) PUBLIC_ROUTES for stable sitemap output.
 */
export const MARKETING_ROUTES: readonly MarketingRoute[] = [
  {
    path: '/',
    priority: '1.0',
    changefreq: 'weekly',
    title: 'EquipQR | Free Work Order Software for Heavy Equipment Repair Shops',
    description:
      'Replace paper work orders with QR tags. Track heavy equipment, parts, labor and preventive maintenance on your phone. Start for $0 a month.',
    heading: 'Ditch the paper work orders.',
    navLabel: 'Home',
    bodyParagraphs: [
      'Replace paper work orders with QR tags. Track heavy equipment, parts, labor and preventive maintenance on your phone. Start for $0 a month.',
      'Scan equipment QR codes in the field, organize teams with role-based access, and close the loop from request to invoice without spreadsheets or paper folders.',
      'Explore feature pages or create a free account to put your first scan live in minutes.',
    ],
  },
  {
    path: '/landing',
    priority: '0.9',
    changefreq: 'monthly',
    title: 'EquipQR | Free Work Order Software for Heavy Equipment Repair Shops',
    description:
      'Replace paper work orders with QR tags. Track heavy equipment, parts, labor and preventive maintenance on your phone. Start for $0 a month.',
    heading: 'EquipQR Marketing Home',
    navLabel: 'Landing',
    canonicalPath: '/',
    bodyParagraphs: [
      'This URL exists for backward compatibility. The canonical marketing home is the root path (/).',
      'EquipQR helps heavy equipment repair shops track equipment with QR codes, manage work orders, collaborate in teams, and export billing to QuickBooks Online.',
      'Use the navigation below to read feature pages, legal policies, or sign up from the interactive app.',
    ],
  },
  ...shopPages.map(page => ({ ...page, priority: '0.9', changefreq: 'monthly' })),
  {
    path: '/solutions/repair-shops',
    priority: '0.8',
    changefreq: 'monthly',
    title: 'Built for Repair Shops',
    description:
      'Scan a machine at drop-off and pull its service record on the phone. Photos stay on the work order. Close the job and create an unsent QuickBooks invoice.',
    heading: 'Find the last repair before you open the hood.',
    navLabel: 'Repair shops',
    bodyParagraphs: [
      'Scan a machine at drop-off and pull its service record on the phone. Photos stay on the work order. Close the job and create an unsent QuickBooks invoice.',
      'A loader hits the lot. You scan the sticker. Last service, open issues, and photos are on the phone.',
    ],
  },
  deriveFeatureMarketingRoute({
    path: '/features/pm-templates',
    priority: '0.8',
    changefreq: 'monthly',
    extraBodyParagraphs: [
      'Attach a checklist. Techs work the same items on the phone. The finished record stays on the work order.',
    ],
  }),
  deriveFeatureMarketingRoute({
    path: '/features/inventory',
    priority: '0.8',
    changefreq: 'monthly',
    extraBodyParagraphs: [
      'Know what is on hand, where it lives, and which alternates you can substitute before technicians arrive on site.',
    ],
  }),
  deriveFeatureMarketingRoute({
    path: '/features/part-lookup-alternates',
    priority: '0.8',
    changefreq: 'monthly',
    navLabel: 'Part lookup',
    extraBodyParagraphs: [
      'Search the part number. See stock and approved substitutes before you place an emergency order.',
    ],
  }),
  deriveFeatureMarketingRoute({
    path: '/features/qr-code-integration',
    priority: '0.8',
    changefreq: 'monthly',
    navLabel: 'QR codes',
    extraBodyParagraphs: [
      'Technicians jump straight into the right record after a scan. No phone trees, no re-typing unit numbers.',
    ],
  }),
  deriveFeatureMarketingRoute({
    path: '/features/google-workspace',
    priority: '0.8',
    changefreq: 'monthly',
    navLabel: 'Google Workspace',
    extraBodyParagraphs: [
      'Connect Google Workspace. Import the directory. Techs sign in with the same Google account they already use.',
    ],
  }),
  deriveFeatureMarketingRoute({
    path: '/features/quickbooks',
    priority: '0.8',
    changefreq: 'monthly',
    navLabel: 'QuickBooks',
    extraBodyParagraphs: [
      'Finished field work becomes unsent invoices with fewer manual line items and less re-keying in accounting.',
    ],
  }),
  deriveFeatureMarketingRoute({
    path: '/features/work-order-management',
    priority: '0.8',
    changefreq: 'monthly',
    navLabel: 'Work orders',
    extraBodyParagraphs: [
      'Statuses, due dates, assignees, and the PM checklist stay on the work order from intake to close.',
    ],
  }),
  deriveFeatureMarketingRoute({
    path: '/features/team-collaboration',
    priority: '0.8',
    changefreq: 'monthly',
    navLabel: 'Teams',
    extraBodyParagraphs: [
      'Each crew sees its own machines and work orders. Manager, Technician, Requestor, and Viewer roles get different views of the same shop.',
    ],
  }),
  deriveFeatureMarketingRoute({
    path: '/features/fleet-visualization',
    priority: '0.8',
    changefreq: 'monthly',
    navLabel: 'Fleet map',
    extraBodyParagraphs: [
      'Check the last recorded location of each machine. Filter by team or location source. No GPS hardware required.',
    ],
  }),
  deriveFeatureMarketingRoute({
    path: '/features/customer-crm',
    priority: '0.8',
    changefreq: 'monthly',
    navLabel: 'Customer CRM',
    extraBodyParagraphs: [
      'See which units belong to which owners, what you have serviced, and what is coming due. All of it ties back to work orders.',
    ],
  }),
  deriveFeatureMarketingRoute({
    path: '/features/mobile-first-design',
    priority: '0.8',
    changefreq: 'monthly',
    navLabel: 'Mobile',
    extraBodyParagraphs: [
      'Work orders, checklists, and scans run on a phone in the yard. The same account works on a tablet or desktop back at the shop.',
    ],
  }),
  {
    path: '/terms-of-service',
    priority: '0.3',
    changefreq: 'yearly',
    title: 'Terms of Service',
    description:
      'Review the Terms of Service for EquipQR, the fleet equipment management platform by Columbia Cloudworks LLC. Covers accounts, billing, data, and liability.',
    heading: 'Terms of Service',
    bodyParagraphs: [
      'Review the Terms of Service for EquipQR, the fleet equipment management platform by Columbia Cloudworks LLC.',
      'This page summarizes legal terms; the full agreement is available in the application when you sign in or create an account.',
    ],
  },
  {
    path: '/privacy-policy',
    priority: '0.3',
    changefreq: 'yearly',
    title: 'Privacy Policy',
    description:
      'What EquipQR collects, which processors handle it, how we protect it, and what rights you have.',
    heading: 'Privacy Policy',
    bodyParagraphs: [
      'EquipQR is committed to describing in plain language what we collect, why we collect it, and your privacy rights.',
      'Read the live policy in the app for the full detail, sections, and tables referenced by compliance workflows.',
    ],
  },
  {
    path: '/right-to-repair',
    priority: '0.3',
    changefreq: 'yearly',
    title: 'Right to Repair',
    description:
      'EquipQR supports your right to repair equipment you already own. We will not hold your records hostage. This page is a public stance, not a contract.',
    heading: 'Right to Repair',
    navLabel: 'Right to Repair',
    bodyParagraphs: [
      'EquipQR supports independent repair and will not hold your operational records hostage. This page is a public stance, not a contract.',
      'It explains common post-sale lock-in patterns in software, hardware, and physical repair, and states what EquipQR will and will not do with customer data and equipment control.',
    ],
  },
  {
    path: '/releases',
    priority: '0.5',
    changefreq: 'weekly',
    title: 'Releases · EquipQR',
    description: 'Customer-facing changes in each published EquipQR release.',
    heading: 'Releases',
    navLabel: 'Releases',
    bodyParagraphs: [
      'Customer-facing changes in each published EquipQR release.',
      'This page is generated from the project changelog at build time, omits the in-progress Unreleased section, and collapses internal-only maintenance notes.',
    ],
  },
];

export const EXPECTED_MARKETING_ROUTE_COUNT = 23;
