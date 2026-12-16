import { FileSpreadsheet, Link2, RefreshCw } from 'lucide-react';
import { landingImage } from '@/lib/landingImage';
import type { Benefit, FeaturePageContent, ShowcaseItem, Step } from './featurePageTypes';

export const content: FeaturePageContent = {
  benefitsTitle: 'Finished jobs become draft invoices',
  benefitsDescription:
    'Match teams to customers once, then export billable hours and parts from completed work orders.',
  stepsTitle: 'Send a job to QuickBooks',
  stepsDescription: 'Connect QuickBooks, map teams to customers, export a completed job as a draft.',
  showcaseTitle: 'QuickBooks export',
  showcaseDescription:
    'A completed work order becomes a draft invoice. Labor, parts, and the mapped customer go with it.',
  showcaseClassName: 'bg-muted/30',
  ctaTitle: 'Export a draft invoice',
  ctaDescription:
    'Connect QuickBooks, map teams to customers, and export a completed job as a draft.',
  ctaPrimaryText: 'Export a draft invoice',
};

export const benefits: Benefit[] = [
  {
    icon: FileSpreadsheet,
    title: 'Review the draft',
    description:
      'Check labor, parts, and job details in QuickBooks Online before sending the invoice. EquipQR retains the export status.',
  },
  {
    icon: Link2,
    title: 'Choose the customer',
    description:
      'Search for the QuickBooks customer in team settings. Work orders use the customer linked to the equipment’s team.',
  },
  {
    icon: RefreshCw,
    title: 'Authorize the connection',
    description:
      'Sign in to Intuit from Organization Settings and authorize EquipQR. The connection refreshes automatically.',
  },
];

export const steps: Step[] = [
  {
    number: 1,
    title: 'Connect QuickBooks',
    description:
      'In Organization Settings → Integrations, connect QuickBooks Online. Authorize via Intuit OAuth. Your org is linked to your QuickBooks company. Connection status is shown in settings.',
  },
  {
    number: 2,
    title: 'Map Teams to Customers',
    description:
      'For each team, map to a QuickBooks customer. Work orders for equipment on that team export to that customer\'s draft invoices. Use the customer search to find and select the right QuickBooks customer.',
  },
  {
    number: 3,
    title: 'Complete Work Orders',
    description:
      'Complete work orders as usual. Only work orders in "Completed" status can be exported. Ensure the equipment has a team and that team has a QuickBooks customer mapping.',
  },
  {
    number: 4,
    title: 'Export to QuickBooks',
    description:
      'From the work order detail, use "Export to QuickBooks" to create a draft invoice. View export history, open the invoice in QuickBooks, and manage billing there. Re-export is blocked once an invoice exists.',
  },
];

export const showcases: ShowcaseItem[] = [
  {
    kind: 'demo-video',
    baseName: 'mobile_export_to_quickbooks',
    alt: 'Animated mobile demo showing a completed EquipQR work order being exported to QuickBooks Online as a draft invoice',
    title: 'Export a Work Order to QuickBooks on Mobile',
    description:
      'Watch a completed work order flow from EquipQR into a QuickBooks Online draft invoice in a few taps. Labor, parts, and customer mapping carry over so you can review and send the invoice from QuickBooks.',
  },
  {
    kind: 'image',
    imageUrl: landingImage('quickbooks-settings-2026-04.webp'),
    imageAlt:
      'Organization Settings showing QuickBooks Online connected, Google Workspace connected, and QR scan location toggle',
    title: 'QuickBooks Connected in Organization Settings',
    description:
      'Connect QuickBooks Online from Organization Settings → Integrations. The connection status badge confirms the OAuth link is active and tokens refresh automatically. No re-authentication needed unless you manually disconnect.',
  },
  {
    kind: 'image',
    imageUrl: landingImage('work-order-detail-2026-04.webp'),
    imageAlt: 'Completed work order detail page showing equipment information, PM checklist status, and assignment',
    title: 'Export Completed Work Orders in One Click',
    description:
      'Once a work order is marked Completed, use the Export to QuickBooks action from the work order detail page. The draft invoice is created in your QuickBooks company, linked to the customer mapped to that equipment\'s team.',
  },
];
