/**
 * Canonical public app origin for Edge Function redirects and invite links.
 *
 * Prefer PUBLIC_SITE_URL per environment. PRODUCTION_URL remains a legacy
 * fallback for existing deployed secrets until they are migrated.
 */

export function isStablePreview(site: string, project = Deno.env.get("SUPABASE_URL")): boolean {
  return site.replace(/\/+$/, "") === "https://preview.equipqr.app" ||
    project?.replace(/\/+$/, "") === "https://uzvtxxvgjzstndbyrwxg.supabase.co";
}

export const DEFAULT_PUBLIC_SITE_URL = "https://equipqr.app";

const RETIRED_PUBLIC_SITE_URLS: Record<string, string> = {
  "https://preview.supabase.app": "https://preview.equipqr.app",
};

export function resolvePublicSiteUrl(): string {
  const publicSiteUrl = Deno.env.get("PUBLIC_SITE_URL")?.trim();
  if (publicSiteUrl) {
    return RETIRED_PUBLIC_SITE_URLS[publicSiteUrl.replace(/\/+$/, "")] ?? publicSiteUrl;
  }

  const legacyProductionUrl = Deno.env.get("PRODUCTION_URL")?.trim();
  if (legacyProductionUrl) {
    return RETIRED_PUBLIC_SITE_URLS[legacyProductionUrl.replace(/\/+$/, "")] ?? legacyProductionUrl;
  }

  return DEFAULT_PUBLIC_SITE_URL;
}
