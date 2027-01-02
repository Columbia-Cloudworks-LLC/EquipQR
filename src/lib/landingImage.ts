export type SitePath = `/${string}`;

export const LANDING_IMAGE_KEYS = [
  'scan-sample.svg',
  'scan-sample-preview.svg',
  'ex014-record.webp',
  'scan-ex014-800.webp',
  'scan-ex014-1536.webp',
  'stock/equipment-yard-640.webp',
  'stock/equipment-yard-1200.webp',
  'stock/workshop-tools-640.webp',
  'stock/workshop-tools-1200.webp',
  'homepage-collage/col-0.webp',
  'homepage-collage/col-1.webp',
  'homepage-collage/col-2.webp',
  'homepage-collage/col-3.webp',
  'teams-list-2026-04.webp',
  'team-detail-2026-04.webp',
  'fleet-map-2026-04.webp',
  'pm-templates-list-2026-04.webp',
  'pm-templates-detail-2026-04.webp',
  'quickbooks-settings-2026-04.webp',
  'work-order-detail-2026-04.webp',
  'work-orders-list-2026-04.webp',
  'equipment-qr-code-modal-2026-04.webp',
  'equipment-list-2026-04.webp',
  'google-workspace-settings-2026-04.webp',
  'mobile-work-orders-2026-04.webp',
  'mobile-work-order-detail-2026-04.webp',
  'mobile-pm-checklist-2026-04.webp',
  'inventory-list-2026-04.webp',
  'inventory-item-detail-2026-04.webp',
  'part-lookup-2026-04.webp',
] as const;

type LandingImageKey = (typeof LANDING_IMAGE_KEYS)[number];

const LANDING_IMAGE_KEY_SET: ReadonlySet<string> = new Set(LANDING_IMAGE_KEYS);

function normalizeLandingImageFilename(filename: string): string {
  return filename.replaceAll('\\', '/').replace(/^\/+/, '');
}

// Same-origin git catalog so a local Force reset does not empty marketing stills.
export function landingImage(filename: string): SitePath {
  const key = normalizeLandingImageFilename(filename);

  if (key.includes('..')) {
    throw new Error(`landingImage(): parent-directory segments are not allowed (${filename})`);
  }

  if (key === 'pr-evidence' || key.startsWith('pr-evidence/')) {
    throw new Error(`landingImage(): pr-evidence/ is not a marketing still (${filename})`);
  }

  if (!LANDING_IMAGE_KEY_SET.has(key)) {
    throw new Error(`landingImage(): unknown landing image key ${key}`);
  }

  const catalogKey = key as LandingImageKey;
  return `/images/landing/${catalogKey}`;
}

// Both SVGs encode the public guide, which stays available to signed-in visitors.
// Use the stable preview domain for local and temporary Vercel builds.
export function sampleTag(hostname: string): SitePath {
  return landingImage(hostname === 'equipqr.app' || hostname === 'www.equipqr.app'
    ? 'scan-sample.svg'
    : 'scan-sample-preview.svg');
}

// The service worker caches WebPs by URL for 30 days. Keep a new filename
// for each composition so the live tag never covers an older baked-in code.
// The prerendered preload and responsive React image share these URLs.
export const scanPhoto = {
  src: landingImage('scan-ex014-1536.webp'),
  srcSet: landingImage('scan-ex014-800.webp') + ' 800w, ' + landingImage('scan-ex014-1536.webp') + ' 1536w',
  sizes: '(max-width: 760px) 100vw, 72vw',
};
