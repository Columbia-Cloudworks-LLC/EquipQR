import type { MarketingRoute } from './marketingRouteTypes';

// This order also drives the public header. Keep this module free of React for prerendering.
export const shopPages = [
  {
    path: '/how-it-works',
    navLabel: 'How It Works',
    title: 'How EquipQR Works for Heavy Equipment Shops',
    heading: 'Skip the trip back to the office.',
    description: 'From a QR tag on an excavator to a completed work order, see how techs log parts, labor and inspections on a phone, even with poor reception.',
    bodyParagraphs: [
      'Import your equipment list as a CSV, print a label and scan it at the machine.',
      'Review labor and parts in the office, download a spreadsheet or create an optional QuickBooks Online draft.',
    ],
  },
  {
    path: '/pricing',
    navLabel: 'Pricing',
    title: 'Equipment Shop Pricing',
    heading: 'Add a mechanic without adding a bill.',
    description: 'EquipQR costs $0 a month for the self-serve shop plan, with unlimited seats and 5 GB of image storage. No credit card or setup fee.',
    bodyParagraphs: [
      'Start for $0 a month. Invite your whole crew and get 5 GB of image storage.',
      'Set up the yard yourself or ask about optional spreadsheet cleanup. No long-term contract.',
    ],
  },
  {
    path: '/security-and-data',
    navLabel: 'Data & Security',
    title: 'Shop Data Ownership, Exports and Security',
    heading: 'Keep your records when you leave.',
    description: 'See how to export your equipment, parts and work orders, how private files are protected and what happens when you cancel.',
    bodyParagraphs: [
      'Your shop owns its equipment records. Download equipment as CSV and work orders with labor and materials as Excel files.',
      'EquipQR works without access to your accounting system. Organization permissions control record access and signed links expire.',
    ],
  },
  {
    path: '/field-proof',
    navLabel: 'Field Proof',
    title: 'Field Proof at 3-A Equipment in Giddings, Texas',
    heading: 'Did every machine get inspected?',
    description: 'See how 3-A Equipment in Giddings, Texas replaced paper inspection records, meet the US engineer behind EquipQR and read recent fixes.',
    bodyParagraphs: [
      '3-A Equipment uses QR tags to bring up inspection history at the machine and show customers what was checked.',
      'US systems engineer Nicholas King of Columbia Cloudworks LLC supports the shop directly. Read the dated release notes for ongoing updates.',
    ],
  },
  {
    path: '/faq',
    navLabel: 'FAQ',
    title: 'Equipment Shop Questions and Answers',
    heading: 'What if the crew won’t use it?',
    description: 'Straight answers about mechanic adoption, building your own tool, prices, QuickBooks, cancellation, private photos and shop data.',
    bodyParagraphs: [
      'Try a single machine first. A tech scans a tag to find its history without searching a binder.',
      'There is no required accounting connection. Equipment and work order exports let you keep your own copy of the records.',
    ],
  },
] as const satisfies readonly Omit<MarketingRoute, 'priority' | 'changefreq'>[];

export type ShopPage = (typeof shopPages)[number];
