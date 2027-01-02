import type { JSX } from 'react';
import { Link } from 'react-router-dom';
import type { LucideIcon } from 'lucide-react';
import { Download, Unlock, Wrench } from 'lucide-react';
import LandingHeader from '@/components/landing/LandingHeader';
import { PageBackButton } from '@/components/layout/PageBackButton';
import LegalFooter from '@/components/layout/LegalFooter';
import { PageSEO } from '@/components/seo/PageSEO';
import { RightToRepairLandscape } from '@/pages/legal/right-to-repair/RightToRepairLandscape';
import {
  EQUIPQR_REPAIR_COMMITMENTS,
  RIGHT_TO_REPAIR_REVIEWED_ON,
  RIGHT_TO_REPAIR_SEO,
} from '@/pages/legal/right-to-repair/rightToRepairContent';
import type { EquipQrCommitmentId } from '@/pages/legal/right-to-repair/types';

const COMMITMENT_ICONS: Record<EquipQrCommitmentId, LucideIcon> = {
  export: Download,
  'no-hostage': Unlock,
  'no-pairing': Wrench,
};

export function RightToRepair(): JSX.Element {
  return (
    <>
      <PageSEO
        title={RIGHT_TO_REPAIR_SEO.title}
        description={RIGHT_TO_REPAIR_SEO.description}
        path={RIGHT_TO_REPAIR_SEO.path}
      />
      <div className="shop-info flex min-h-screen flex-col bg-background">
        <LandingHeader />
        <main
          id="main-content"
          tabIndex={-1}
          className="flex-1 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
        >
          <section className="pb-16 pt-32">
            <div className="container mx-auto px-4">
              <div className="mx-auto max-w-3xl">
                <PageBackButton className="mb-6" />
                <div>
                  <h1
                    data-route-heading="true"
                    tabIndex={-1}
                    className="mt-3 text-4xl font-bold tracking-tight text-foreground sm:text-5xl"
                  >
                    Right to Repair
                  </h1>
                  <p className="mt-6 text-lg text-muted-foreground sm:text-xl">
                    You should be able to repair the machines you own and take your service
                    history with you. We will not hold your data hostage.
                  </p>
                  <p className="mt-4 text-sm text-muted-foreground">
                    Last reviewed {RIGHT_TO_REPAIR_REVIEWED_ON}. This page is a statement of
                    principles. It is not a contract and does not change the{' '}
                    <Link to="/terms-of-service" className="underline hover:text-foreground">
                      Terms of Service
                    </Link>{' '}
                    or{' '}
                    <Link to="/privacy-policy" className="underline hover:text-foreground">
                      Privacy Policy
                    </Link>
                    .
                  </p>
                </div>
              </div>
            </div>
          </section>

          <section
            aria-labelledby="commitments-heading"
            className="border-y border-border/50 bg-muted/20 py-16"
          >
            <div className="container mx-auto max-w-3xl px-4">
              <h2 id="commitments-heading" className="mb-6 text-3xl font-bold">
                What we commit to
              </h2>
              <ul className="divide-y border-y">
                {EQUIPQR_REPAIR_COMMITMENTS.map((commitment) => {
                  const Icon = COMMITMENT_ICONS[commitment.id];
                  return (
                    <li key={commitment.id} className="flex items-start gap-4 py-5">
                      <Icon className="mt-1 h-6 w-6 shrink-0 text-primary" aria-hidden />
                      <div>
                        <h3 className="text-xl font-semibold">{commitment.title}</h3>
                        <p className="mt-1 text-muted-foreground">{commitment.body}</p>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          </section>

          <div className="container mx-auto px-4 py-16">
            <RightToRepairLandscape />
          </div>

          <section className="border-t border-border/50 bg-muted/20 py-16">
            <div className="container mx-auto max-w-3xl space-y-4 px-4">
              <h2 className="text-2xl font-bold">Access to repair records</h2>
              <p className="text-muted-foreground">
                A dealer login or a discontinued cloud service can interrupt a repair.
                Shops need access to the work they have already documented.
              </p>
              <p className="text-muted-foreground">
                To suggest a correction to a case summary, email{' '}
                <a
                  href="mailto:nicholas.king@columbiacloudworks.com"
                  className="[overflow-wrap:anywhere] underline hover:text-foreground"
                >
                  nicholas.king@columbiacloudworks.com
                </a>
                .
              </p>
            </div>
          </section>
        </main>
        <LegalFooter />
      </div>
    </>
  );
}
