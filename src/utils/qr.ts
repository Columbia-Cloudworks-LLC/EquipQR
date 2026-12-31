/**
 * Shared QR code utilities for URL construction and data-URL generation.
 *
 * Centralises route patterns and QR rendering so PDF generators, UI dialogs,
 * and redirect handlers all agree on the same URL shapes.
 */

// ── Route path builders (relative, no origin) ──

/**
 * Build the relative path for an equipment QR code.
 *
 * When `orgId` is provided the path includes a `?org=` query parameter so the
 * QR scan landing page (`EquipmentQRScan`) can perform a single-org lookup
 * rather than a cross-org membership scan.  Callers that do not know the org
 * at generation time (e.g. PDF generators) may omit it; the landing page falls
 * back to a multi-org lookup for backward compatibility.
 */
export function equipmentQRPath(equipmentId: string, orgId?: string): string {
  const base = `/qr/equipment/${equipmentId}`;
  return orgId ? `${base}?org=${encodeURIComponent(orgId)}` : base;
}

export function inventoryQRPath(itemId: string): string {
  return `/qr/inventory/${itemId}`;
}

export function workOrderQRPath(workOrderId: string): string {
  return `/qr/work-order/${workOrderId}`;
}

/** Public operator daily check-in QR (token-based, non-enumerable). */
export function operatorCheckInQRPath(token: string): string {
  return `/qr/operator-check-in/${encodeURIComponent(token)}`;
}

/** Public quick form QR (token-based, non-enumerable, #1184). */
export function quickFormQRPath(token: string): string {
  return `/qr/quick-form/${encodeURIComponent(token)}`;
}

/** Origins accepted when decoding printed stickers against a different dev host. */
const EQUIPQR_QR_ORIGINS = new Set([
  'https://equipqr.app',
  'https://www.equipqr.app',
  'https://preview.equipqr.app',
]);

const RESERVED_QR_FIRST_SEGMENTS = new Set([
  'equipment',
  'inventory',
  'work-order',
  'operator-check-in',
  'quick-form',
]);

export type ParseEquipQRTargetResult =
  | { ok: true; kind: 'equipment'; equipmentId: string; path: string; orgId?: string }
  | { ok: true; kind: 'receiving'; path: string }
  | { ok: true; kind: 'inventory'; itemId: string; path: string }
  | { ok: true; kind: 'workOrder'; workOrderId: string; path: string }
  | { ok: true; kind: 'operatorCheckIn'; token: string; path: string }
  | { ok: true; kind: 'quickForm'; token: string; path: string }
  | {
      ok: false;
      reason: 'empty' | 'malformed' | 'external' | 'unsupported';
      message: string;
    };

/**
 * Parse QR decode results into EquipQR routes. Accepts relative paths and
 * absolute URLs on the current origin or known EquipQR production/preview hosts.
 */
export function parseEquipQRTarget(
  rawValue: string,
  currentOrigin: string = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:8080'
): ParseEquipQRTargetResult {
  const malformed = { ok: false, reason: 'malformed', message: 'Could not read this QR link.' } as const;
  const unsupported = { ok: false, reason: 'unsupported', message: 'Unsupported EquipQR link.' } as const;
  if (typeof rawValue !== 'string' || rawValue.length > 2048) return malformed;
  const trimmed = rawValue.trim();
  if (!trimmed) return { ok: false, reason: 'empty', message: 'No QR content.' };
  if (trimmed.includes('\\') || Array.from(trimmed).some(c => c.charCodeAt(0) < 32)) return malformed;

  try {
    const url = new URL(trimmed, currentOrigin);
    const baseOrigin = new URL(currentOrigin).origin;
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password ||
        (url.origin !== baseOrigin && !EQUIPQR_QR_ORIGINS.has(url.origin))) {
      return { ok: false, reason: 'external', message: 'This QR code is not an EquipQR link.' };
    }

    // Check before URL normalization can remove dot segments. Only decode each identifier once.
    const rawPath = trimmed.split(/[?#]/, 1)[0];
    if (/(?:^|\/)(?:\.|%2e){1,2}(?:\/|$)/i.test(rawPath)) return malformed;
    if (url.pathname === '/dashboard/inventory/receiving') {
      const query = url.searchParams;
      const job = query.get('job');
      const lot = query.get('lot');
      const bin = query.get('bin');
      const copy = query.get('copy');
      if (!job || !/^[a-f0-9-]{36}$/i.test(job)) return malformed;
      const prefix = '/dashboard/inventory/receiving?job=' + job;
      if (bin && /^[A-Z0-9][A-Z0-9._-]{0,47}$/.test(bin)) {
        return {ok:true,kind:'receiving',path:prefix+'&view=Lots&bin='+encodeURIComponent(bin)};
      }
      if (!lot || !/^[a-f0-9-]{36}$/i.test(lot) || !copy || !/^\d+$/.test(copy)) return malformed;
      return {ok:true,kind:'receiving',path:prefix+'&view=Labels&lot='+lot+'&copy='+copy};
    }
    const segments = url.pathname.replace(/\/$/, '').split('/');
    if (segments[1] !== 'qr' || ![3, 4].includes(segments.length)) return unsupported;
    const legacy = segments.length === 3;
    const kind = legacy ? 'equipment' : segments[2];
    const id = decodeURIComponent(segments[legacy ? 2 : 3]);
    if (!/^[A-Za-z0-9_-]{1,256}$/.test(id)) return malformed;
    if (legacy && RESERVED_QR_FIRST_SEGMENTS.has(id.toLowerCase())) return unsupported;
    // URLSearchParams alone replaces malformed UTF-8 with a replacement character.
    decodeURIComponent(url.search);
    const params = url.searchParams;
    if ([...params.keys()].some(key => params.getAll(key).length !== 1)) return malformed;
    const orgId = params.get('org') ?? undefined;
    if (orgId !== undefined && !/^[A-Za-z0-9_-][A-Za-z0-9_ -]{0,127}$/.test(orgId)) return malformed;
    switch (kind) {
      case 'equipment':
        return { ok: true, kind, equipmentId: id, orgId, path: equipmentQRPath(id, orgId) };
      case 'inventory':
        return { ok: true, kind, itemId: id, path: inventoryQRPath(id) };
      case 'work-order':
        return { ok: true, kind: 'workOrder', workOrderId: id, path: workOrderQRPath(id) };
      case 'operator-check-in':
        return { ok: true, kind: 'operatorCheckIn', token: id, path: operatorCheckInQRPath(id) };
      case 'quick-form':
        return { ok: true, kind: 'quickForm', token: id, path: quickFormQRPath(id) };
      default: return unsupported;
    }
  } catch {
    return malformed;
  }
}

// ── Full-URL builder ──

export function qrFullUrl(relativePath: string): string {
  return `${window.location.origin}${relativePath}`;
}

// ── QR data-URL generation (for embedding in PDFs / images) ──

export interface QRAsset {
  targetUrl: string;
  dataUrl: string;
}

const QR_OPTIONS = {
  width: 256,
  margin: 2,
  color: { dark: '#000000', light: '#FFFFFF' },
} as const;

export async function generateQRDataUrl(targetUrl: string): Promise<string> {
  const QRCode = (await import('qrcode')).default;
  return QRCode.toDataURL(targetUrl, QR_OPTIONS);
}

export async function buildQRAsset(targetUrl: string): Promise<QRAsset> {
  const dataUrl = await generateQRDataUrl(targetUrl);
  return { targetUrl, dataUrl };
}
