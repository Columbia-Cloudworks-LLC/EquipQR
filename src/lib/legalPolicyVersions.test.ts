import { describe, expect, it } from 'vitest';
import * as edgePolicy from '../../supabase/functions/_shared/legal-policy-versions';
import { PRIVACY_POLICY_LAST_UPDATED } from '@/pages/legal/privacy/privacyPolicyMeta';
import { ACCEPTANCE_VERSION, PRIVACY_VERSION_HASH } from './legalPolicyVersions';

describe('signup policy versions', () => {
  it('identifies the privacy policy displayed to the person signing up', () => {
    const published = new Date(`${PRIVACY_POLICY_LAST_UPDATED} UTC`).toISOString().slice(0, 10);
    expect(PRIVACY_VERSION_HASH).toBe(`equipqr-privacy-${published}`);
  });

  it('keys pending acceptances by the policy pair recorded by the Edge Function', () => {
    expect(ACCEPTANCE_VERSION).toBe(`${edgePolicy.TERMS_VERSION_HASH}:${edgePolicy.PRIVACY_VERSION_HASH}`);
  });
});
