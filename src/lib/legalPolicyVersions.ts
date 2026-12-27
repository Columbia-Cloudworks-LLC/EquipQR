/**
 * Semantic version tokens for Terms + Privacy evidence rows.
 * Bump these whenever published legal pages materially change.
 *
 * Edge Function `record-terms-acceptance` duplicates these in
 * `supabase/functions/_shared/legal-policy-versions.ts` — keep both files in sync.
 */
export const TERMS_VERSION_HASH = 'equipqr-terms-2026-05-03';
export const PRIVACY_VERSION_HASH = 'equipqr-privacy-2026-10-14';
export const ACCEPTANCE_VERSION = `${TERMS_VERSION_HASH}:${PRIVACY_VERSION_HASH}`;
