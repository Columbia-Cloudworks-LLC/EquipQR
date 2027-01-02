import { SUPPORT_DOCS_URL } from '@/lib/documentationUrl';
import { founderEmail } from './ShopSections';
import { Link } from 'react-router-dom';
import { ExternalLink } from '@/components/ui/external-link';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion';

const CONTACT_EMAIL = 'mailto:' + founderEmail;
const GITHUB_REPO_URL = 'https://github.com/Columbia-Cloudworks-LLC/EquipQR';
const COLUMBIA_CLOUDWORKS_URL = 'https://columbiacloudworks.com';

interface FooterLinkItem {
  href: string;
  label: string;
  type: 'email' | 'route' | 'external';
  showIcon?: boolean;
}

interface FooterSection {
  title: string;
  links: FooterLinkItem[];
}

const footerSections: FooterSection[] = [
  {
    title: 'Product',
    links: [
      { href: '/#features', label: 'All features', type: 'route' },
      { href: '/how-it-works', label: 'How It Works', type: 'route' },
      {
        href: '/features/qr-code-integration',
        label: 'QR equipment tracking',
        type: 'route',
      },
      {
        href: '/features/work-order-management',
        label: 'Work order management',
        type: 'route',
      },
      { href: '/features/quickbooks', label: 'QuickBooks export', type: 'route' },
      { href: '/features/inventory', label: 'Parts inventory', type: 'route' },
      { href: '/pricing', label: 'Pricing', type: 'route' },
    ],
  },
  {
    title: 'Company',
    links: [
      { href: '/field-proof', label: 'Field Proof', type: 'route' },
      { href: '/solutions/repair-shops', label: 'Repair shops', type: 'route' },
      { href: '/faq', label: 'FAQ', type: 'route' },
      {
        href: COLUMBIA_CLOUDWORKS_URL,
        label: 'Columbia Cloudworks',
        type: 'external',
      },
      { href: '/releases', label: 'System changelog', type: 'route' },
    ],
  },
  {
    title: 'Legal',
    links: [
      { href: '/security-and-data#export', label: 'Data export & cancellation policy', type: 'route' },
      { href: '/security-and-data#privacy', label: 'Privacy & no-AI-training pledge', type: 'route' },
      { href: '/terms-of-service', label: 'Terms', type: 'route' },
      { href: '/privacy-policy', label: 'Privacy', type: 'route' },
      { href: '/do-not-sell-or-share', label: 'Do Not Sell or Share', type: 'route' },
      { href: '/privacy-request', label: 'Privacy request', type: 'route' },
      { href: '/security', label: 'Security controls', type: 'route' },
      { href: '/right-to-repair', label: 'Right to Repair', type: 'route' },
    ],
  },
  {
    title: 'Connect',
    links: [
      { href: CONTACT_EMAIL, label: 'Direct US founder support', type: 'email' },
      { href: '/support', label: 'Support', type: 'route' },
      { href: SUPPORT_DOCS_URL, label: 'Help Center', type: 'external' },
      {
        href: GITHUB_REPO_URL,
        label: 'GitHub',
        type: 'external',
        showIcon: true,
      },
    ],
  },
];

const footerLinkDecorationClassName =
  'text-muted-foreground no-underline transition-colors hover:text-foreground hover:underline motion-reduce:transition-none';

function renderFooterLink(item: FooterLinkItem, className: string) {
  if (item.type === 'route') {
    return (
      <Link to={item.href} className={className}>
        {item.label}
      </Link>
    );
  }

  if (item.type === 'external') {
    return (
      <ExternalLink
        href={item.href}
        className={className}
        showIcon={item.showIcon ?? false}
      >
        {item.label}
      </ExternalLink>
    );
  }

  return (
    <a href={item.href} className={className}>
      {item.label}
    </a>
  );
}

const LandingFooter = () => {
  const currentYear = new Date().getFullYear();
  const footerLinkClassName =
    `flex items-center min-h-[44px] py-3 text-sm ${footerLinkDecorationClassName}`;

  return (
    <footer className="shop-footer mt-auto">
      <nav
        className="shop-wrap py-8 sm:py-10"
        aria-label="Footer navigation"
      >
        <p className="text-sm text-muted-foreground max-w-xl mb-8">
          EquipQR tracks work orders and service records for heavy equipment shops.
        </p>
        <div className="sm:hidden">
          <Accordion
            type="multiple"
            className="border-t border-border/60"
          >
            {footerSections.map((section) => (
              <AccordionItem key={section.title} value={section.title}>
                <AccordionTrigger className="min-h-13 py-4 text-sm font-semibold text-foreground hover:no-underline">
                  {section.title}
                </AccordionTrigger>
                <AccordionContent>
                  <ul className="pb-2">
                    {section.links.map((item) => (
                      <li key={`${section.title}-${item.label}`}>
                        {renderFooterLink(item, footerLinkClassName)}
                      </li>
                    ))}
                  </ul>
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </div>

        <div className="hidden grid-cols-2 gap-8 sm:grid sm:grid-cols-4">
          {footerSections.map((section) => (
            <div key={section.title}>
              <h3 className="mb-3 text-sm font-semibold text-foreground">{section.title}</h3>
              <ul className="space-y-2 text-sm text-muted-foreground">
                {section.links.map((item) => (
                  <li key={`${section.title}-${item.label}`}>
                    {renderFooterLink(item, footerLinkDecorationClassName)}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="mt-8 pt-6 border-t border-border flex flex-col sm:flex-row justify-between items-center gap-3 text-sm text-muted-foreground">
          <div className="text-center sm:text-left">
            <p>© {currentYear} EquipQR®</p>
            <p className="text-xs">EquipQR® is a registered trademark of Columbia Cloudworks LLC.</p>
          </div>
          <ExternalLink
            href={COLUMBIA_CLOUDWORKS_URL}
            className={`flex items-center gap-1.5 ${footerLinkDecorationClassName}`}
            showIcon={false}
          >
            <img
              src="/images/brand/icons/Columbia-Cloudworks-Icon-Small.png"
              alt=""
              className="w-5 h-5 rounded-sm opacity-90 ring-1 ring-background/10"
            />
            Columbia Cloudworks LLC
          </ExternalLink>
        </div>
      </nav>
    </footer>
  );
};

export default LandingFooter;
