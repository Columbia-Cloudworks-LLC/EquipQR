import { PRIVACY_VERSION_HASH, TERMS_VERSION_HASH } from '../../supabase/functions/_shared/legal-policy-versions';

export { PRIVACY_VERSION_HASH, TERMS_VERSION_HASH };
export const ACCEPTANCE_VERSION = `${TERMS_VERSION_HASH}:${PRIVACY_VERSION_HASH}`;
