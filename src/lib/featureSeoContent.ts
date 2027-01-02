/**
 * Live SEO copy for public marketing feature pages (/features/*).
 * HowTo JSON-LD steps come from visible Step[] on each feature page.
 */

export interface FeatureFaqItem {
  question: string;
  answer: string;
}

export interface FeatureSeoEntry {
  path: string;
  /** Used by PageSEO (suffix "| EquipQR" added automatically except path "/" elsewhere). */
  pageTitle: string;
  description: string;
  group: 'At the machine' | 'Parts and equipment' | 'In the office';
  breadcrumbLabel: string;
  heroTitle: string;
  heroDescription: string;
  faq?: FeatureFaqItem[];
  howTo?: {
    name: string;
    description: string;
  };
}

export const FEATURE_SEO_BY_PATH: Record<string, FeatureSeoEntry> = {
  '/features/qr-code-integration': {
    path: '/features/qr-code-integration',
    pageTitle: 'QR Code Equipment Tracking for Heavy Equipment Repair Shops',
    description:
      'Scan equipment QR codes to open service history, work orders, and PM checklists from any phone. Generate printable QR labels for your fleet.',
    group: 'At the machine',
    breadcrumbLabel: 'QR Code Tracking',
    heroTitle: 'Stop hunting for the service binder.',
    heroDescription:
      'Scan equipment QR codes to open service history, work orders, and PM checklists from any phone. Generate printable QR labels for your fleet.',
    faq: [
      {
        question: 'Do technicians need to install an app to scan QR codes?',
        answer:
          'Technicians can use the EquipQR web app with any smartphone browser or use built-in camera flows depending on device settings. QR stickers encode HTTPS URLs so scans route straight into the signed-in workflow.',
      },
      {
        question: 'Can QR scanning connect customers to service requests?',
        answer:
          'A shop can give a customer the Requestor role on a team. They can then scan a machine on that team to request work.',
      },
      {
        question: 'Is EquipQR free for heavy equipment repair shops?',
        answer:
          'The self-serve plan costs $0 per month with unlimited seats and 5 GB of image storage.',
      },
    ],
    howTo: {
      name: 'How QR code tracking works in EquipQR',
      description: 'Print labels, stick them on machines, and scan on the job.',
    },
  },
  '/features/work-order-management': {
    path: '/features/work-order-management',
    pageTitle: 'Work Order Management Software for Heavy Equipment Repair',
    description:
      'Assign a repair to a technician. Keep the parts, photos and inspection checklist on the same ticket.',
    group: 'At the machine',
    breadcrumbLabel: 'Work Orders',
    heroTitle: 'Keep the next repair off a clipboard.',
    heroDescription:
      'Assign a repair to a technician. Keep the parts, photos and inspection checklist on the same ticket.',
    faq: [
      {
        question: 'Can work orders include preventive maintenance checklists?',
        answer:
          'Yes. Attach PM templates so technicians complete inspections consistently while supervisors monitor overdue items from dashboards.',
      },
      {
        question: 'How does QuickBooks export relate to work orders?',
        answer:
          'Completed work orders can be exported as QuickBooks Online unsent invoices when integrations are configured. Summarized billing lines reduce duplicate entry.',
      },
      {
        question: 'Does EquipQR support team assignment?',
        answer:
          'Work orders can target teams or individual technicians with acceptance flows so dispatch stays accountable.',
      },
    ],
    howTo: {
      name: 'How work orders flow in EquipQR',
      description: 'Work orders tie equipment, teams, PM templates, and inventory into one workflow.',
    },
  },
  '/features/quickbooks': {
    path: '/features/quickbooks',
    pageTitle: 'QuickBooks Work Order Invoice Export for Repair Shops',
    description:
      'Push completed jobs into QuickBooks Online as unsent invoices with summarized Labor and Parts lines. Fewer spreadsheets between shop floor and accounting.',
    group: 'In the office',
    breadcrumbLabel: 'QuickBooks',
    heroTitle: 'Stop retyping finished jobs.',
    heroDescription:
      'Link QuickBooks Online, map teams to customers, and export completed work orders as unsent invoices in one guided workflow.',
    faq: [
      {
        question: 'Which QuickBooks product does EquipQR integrate with?',
        answer:
          'EquipQR integrates with QuickBooks Online via Intuit OAuth. Connection status appears inside Organization Settings so admins know tokens remain healthy.',
      },
      {
        question: 'What appears on customer-facing invoice exports?',
        answer:
          'Exports summarize labor and parts per EquipQR billing conventions. Operators finalize wording inside QuickBooks before sending invoices.',
      },
      {
        question: 'Can I reconnect QuickBooks if tokens expire?',
        answer:
          'Revisit Organization Settings, then Integrations, to reconnect. Check the customer mapping before your next export.',
      },
    ],
    howTo: {
      name: 'How QuickBooks integration works',
      description: 'QuickBooks integration links work orders, teams, and customers to your accounting workflow.',
    },
  },
  '/features/inventory': {
    path: '/features/inventory',
    pageTitle: 'Repair Shop Parts Inventory & Stock Alerts',
    description:
      'Track parts, receipts, issues, and low-stock alerts with audit trails linked to equipment compatibility rules and work orders.',
    group: 'Parts and equipment',
    breadcrumbLabel: 'Inventory',
    heroTitle: 'Catch the last filter before it’s gone.',
    heroDescription:
      'Check which machines a part fits, see how many are on the shelf and set a low-stock alert.',
    faq: [
      {
        question: 'Can inventory tie to equipment compatibility?',
        answer:
          'Yes. Define compatibility links so preferred parts surface while technicians log consumption against work orders.',
      },
      {
        question: 'Do low-stock alerts notify teams?',
        answer:
          'EquipQR highlights low-stock thresholds inside dashboards so purchasers can reorder before jobs stall.',
      },
      {
        question: 'Is barcode or QR supported for inventory?',
        answer:
          'You can print QR labels for inventory items. Scan a label to open the matching item in EquipQR.',
      },
    ],
    howTo: {
      name: 'How inventory management works',
      description: 'Inventory connects receipts, issues, and alerts with equipment-aware workflows.',
    },
  },
  '/features/part-lookup-alternates': {
    path: '/features/part-lookup-alternates',
    pageTitle: 'Part Lookup & Alternate Groups for Equipment Shops',
    description:
      'Search OEM and aftermarket parts, compare alternates, and pull substitutes directly into work orders when preferred stock runs dry.',
    group: 'Parts and equipment',
    breadcrumbLabel: 'Part Lookup',
    heroTitle: 'The part is out of stock. What fits?',
    heroDescription:
      'Search a part number to see which alternatives your shop has recorded. Check the stock count before you start the repair.',
    faq: [
      {
        question: 'How does Part Lookup integrate with inventory?',
        answer:
          'Lookup surfaces live stock counts alongside alternate groups so planners see availability before issuing parts to a technician.',
      },
      {
        question: 'Can shops maintain alternate relationships?',
        answer:
          'Yes. Group the part numbers your shop has confirmed can substitute for each other.',
      },
      {
        question: 'Can I search with part of a number?',
        answer:
          'Yes. Enter the beginning of a part number, SKU or external ID to see numbers that start with those characters.',
      },
    ],
    howTo: {
      name: 'How part lookup works',
      description:
        'Part Lookup and alternates sit with Inventory Management and work orders so a search can become a used part on the job.',
    },
  },
  '/features/pm-templates': {
    path: '/features/pm-templates',
    pageTitle: 'Heavy Equipment PM Templates & Inspection Checklists',
    description:
      'Add an inspection checklist to the work order for a forklift, excavator or trailer. Keep the completed checks with that machine.',
    group: 'At the machine',
    breadcrumbLabel: 'PM Templates',
    heroTitle: 'Put the inspection on the ticket.',
    heroDescription:
      'Add a checklist for the machine you’re servicing. Record each inspection item on the work order.',
    faq: [
      {
        question: 'Which equipment templates ship out of the box?',
        answer:
          'EquipQR includes heavy-equipment-friendly templates such as forklifts, excavators, scissor lifts, skid steers, trailers, and compressors. Each is organized into inspection sections.',
      },
      {
        question: 'Can templates evolve over time?',
        answer:
          'Org admins can clone, refine, and retire templates while preserving historical PM records on closed work orders.',
      },
      {
        question: 'Do PM templates enforce photo evidence?',
        answer:
          'You can attach photos to the work order. Ask your shop which inspection items need a photo.',
      },
    ],
    howTo: {
      name: 'How PM templates attach to work orders',
      description: 'Attach a PM template to a work order and work the checklist on that job.',
    },
  },
  '/features/google-workspace': {
    path: '/features/google-workspace',
    pageTitle: 'Google Workspace SSO & Directory Sync for EquipQR',
    description:
      'Let technicians sign in with Google Workspace, sync directory users, and onboard shops without juggling separate passwords.',
    group: 'In the office',
    breadcrumbLabel: 'Google Workspace',
    heroTitle: 'Skip another set of passwords.',
    heroDescription:
      'Connect your Workspace directory, import your crew and let members sign in with their Google accounts.',
    faq: [
      {
        question: 'Does EquipQR replace Google MFA?',
        answer:
          'Google Authentication policies still apply. EquipQR inherits whatever MFA posture Workspace requires.',
      },
      {
        question: 'Can admins limit imported roles?',
        answer:
          'Import people as members and select Admin only for those who need organization-wide controls. Assign team roles separately.',
      },
      {
        question: 'Will directory sync pick up new hires?',
        answer:
          'Re-sync operations refresh membership lists so staffing changes propagate without manual CSV juggling.',
      },
    ],
    howTo: {
      name: 'How Google Workspace onboarding works',
      description: 'Google Workspace integration connects your directory to EquipQR in a few steps.',
    },
  },
  '/features/team-collaboration': {
    path: '/features/team-collaboration',
    pageTitle: 'Team Roles & Collaboration for Equipment Organizations',
    description:
      'Assign Manager, Technician, Requestor or Viewer access to each team. Control who can see and update equipment and jobs.',
    group: 'In the office',
    breadcrumbLabel: 'Teams & Roles',
    heroTitle: 'Set access for each crew.',
    heroDescription:
      'Choose who can view equipment, request service, work on repairs or manage the team.',
    faq: [
      {
        question: 'What is the Requestor role?',
        answer:
          'Requestors are trusted customer-facing teammates who can initiate work from QR-enabled intake flows without receiving full technician privileges.',
      },
      {
        question: 'Can teams isolate equipment?',
        answer:
          'Yes. Assign equipment and work-order scopes per team so regional crews only interact with their fleet.',
      },
      {
        question: 'Are audit logs available?',
        answer:
          'Owners and admins can open the audit log to review recorded changes.',
      },
    ],
    howTo: {
      name: 'How teams collaborate in EquipQR',
      description: 'Teams connect people, equipment, and work orders in one place.',
    },
  },
  '/features/fleet-visualization': {
    path: '/features/fleet-visualization',
    pageTitle: 'Fleet Map & Last-Known Location for Heavy Equipment',
    description:
      'Find a machine’s last recorded location. Filter markers by team or location source and plan nearby service calls.',
    group: 'Parts and equipment',
    breadcrumbLabel: 'Fleet Map',
    heroTitle: 'Where did the loader end up?',
    heroDescription:
      "See the last recorded position of each machine that has location data.",
    faq: [
      {
        question: 'Does EquipQR require GPS hardware?',
        answer:
          'No dedicated GPS puck is required. Shops capture addresses or coordinates already recorded during dispatch.',
      },
      {
        question: 'How do I check upcoming service?',
        answer:
          'Open the equipment record to review service dates. Check the work order list before dispatching a technician.',
      },
      {
        question: 'How often should locations update?',
        answer:
          'Update the record each time the machine changes job sites. The map shows the last recorded location.',
      },
    ],
    howTo: {
      name: 'How fleet visualization works',
      description: 'See where each team last recorded its equipment and check how those locations were captured.',
    },
  },
  '/features/customer-crm': {
    path: '/features/customer-crm',
    pageTitle: 'Customer CRM Linked to Equipment Service History',
    description:
      'Keep owners, locations, and contacts aligned with each asset so invoices and service narratives stay tied to the right customer.',
    group: 'In the office',
    breadcrumbLabel: 'Customer CRM',
    heroTitle: 'Which machines belong to this customer?',
    heroDescription:
      'Link equipment to customers. Look up the repairs and inspections recorded for each machine.',
    faq: [
      {
        question: 'Can one customer own many assets?',
        answer:
          'Yes. Link each machine to the same customer and review its own service and inspection history.',
      },
      {
        question: 'Does CRM integrate with QuickBooks customers?',
        answer:
          'Team-to-customer mappings help invoice exports land on the correct QuickBooks profile.',
      },
      {
        question: 'Who can edit customer records?',
        answer:
          'Ask an owner or administrator to update the customer’s contact details. Access depends on your organization role.',
      },
    ],
    howTo: {
      name: 'How Customer CRM works',
      description: 'Customer CRM connects clients, equipment, and service history in one place.',
    },
  },
  '/features/mobile-first-design': {
    path: '/features/mobile-first-design',
    pageTitle: 'Mobile CMMS Experience for Field Technicians',
    description:
      'Responsive layouts, offline-friendly workflows, and touch-first interactions keep crews productive on phones and tablets.',
    group: 'At the machine',
    breadcrumbLabel: 'Mobile Work Orders',
    heroTitle: 'Leave the desk. Keep the work order.',
    heroDescription:
      'Scan a machine, update the job and complete a checklist from your phone. Open saved records when you lose signal.',
    faq: [
      {
        question: 'Which workflows support offline mode?',
        answer:
          'Open a saved machine, work order or checklist in the same browser you used online. Reconnect with the app open and check for pending or failed changes.',
      },
      {
        question: 'Can I use a phone camera to scan a label?',
        answer:
          'Yes. Open the link from your phone camera and sign in with the account your shop uses.',
      },
      {
        question: 'Can tablets run the same maps as desktops?',
        answer:
          'Fleet visualizations scale responsively so yard coordinators can mirror dispatcher boards.',
      },
    ],
    howTo: {
      name: 'How mobile-first workflows behave',
      description: 'EquipQR works in the shop, in the field, or at a desk.',
    },
  },
};

export function getFeatureSeoByPath(pathname: string): FeatureSeoEntry | undefined {
  return FEATURE_SEO_BY_PATH[pathname];
}
