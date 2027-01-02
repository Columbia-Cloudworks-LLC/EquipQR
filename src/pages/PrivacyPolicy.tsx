import { PublicDocument } from '@/components/legal/PublicDocument';
import { PageBackButton } from '@/components/layout/PageBackButton';
import { PageSEO } from '@/components/seo/PageSEO';
import {
  PRIVACY_POLICY_LAST_UPDATED,
  PRIVACY_POLICY_SEO,
} from '@/pages/legal/privacy/privacyPolicyMeta';
import { privacyPolicySectionComponents } from '@/pages/legal/privacy/privacyPolicySectionComponents';

export default function PrivacyPolicy() {
  return (
    <PublicDocument>
      <PageSEO
        title={PRIVACY_POLICY_SEO.title}
        description={PRIVACY_POLICY_SEO.description}
        path={PRIVACY_POLICY_SEO.path}
      />
      <div className="mb-8">
        <PageBackButton className="mb-4" />
        <div className="text-center">
          <h1 className="text-4xl font-bold mb-4">Privacy Policy</h1>
          <p className="text-muted-foreground">Last updated: {PRIVACY_POLICY_LAST_UPDATED}</p>
        </div>
      </div>

      <nav className="policy-links" aria-label="Privacy topics">
        <a href="#notice-at-collection">Data collected</a>
        <a href="#cookies">Cookies & storage</a>
        <a href="#rights">Your rights</a>
        <a href="/privacy-request">Make a request</a>
      </nav>
      <div className="space-y-8">
        {privacyPolicySectionComponents.map(({ id, Component }) => (
          <Component key={id} />
        ))}
      </div>
    </PublicDocument>
  );
}
