import { CustomerAccountSummary } from '@/features/teams/components/CustomerAccountSummary';
import { StandardFeaturePage } from '@/components/landing/features/StandardFeaturePage';
import { benefits, content, showcases, steps } from './data/customerCrmData';

const CustomerCRMFeature = () => (
  <StandardFeaturePage
    seoPath="/features/customer-crm"
    content={content}
    benefits={benefits}
    steps={steps}
    showcases={showcases}
    afterBenefits={
      <section className="shop-wrap pb-12" aria-label="Sample customer account">
        <div className="grid gap-6 border-l-4 border-[#ffc328] bg-[#1c2024] p-6 text-white md:grid-cols-2 md:p-8">
          <div className="min-w-0 space-y-3 [overflow-wrap:anywhere]">
            <p className="text-sm font-semibold uppercase tracking-wide text-[#ffc328]">Example from a team page</p>
            <CustomerAccountSummary customer={{
              name: 'North Cut Excavating',
              phone: '(312) 555-0142',
              email: 'yard@example.com',
              status: 'active',
              is_tax_exempt: false,
              notes: 'Call Jamie before ordering parts.',
            }} />
          </div>
          <div className="min-w-0 self-center">
            <h3 className="font-semibold">West yard team</h3>
            <p className="mb-3 mt-1 text-sm text-gray-300">Machines assigned to this team</p>
            <dl className="divide-y divide-white/20">
              <div className="flex flex-wrap justify-between gap-2 py-2"><dt>EX-014 · Excavator</dt><dd>Hose replacement</dd></div>
              <div className="flex flex-wrap justify-between gap-2 py-2"><dt>LD-022 · Loader</dt><dd>500-hour service</dd></div>
            </dl>
          </div>
        </div>
      </section>
    }
  />
);

export default CustomerCRMFeature;
