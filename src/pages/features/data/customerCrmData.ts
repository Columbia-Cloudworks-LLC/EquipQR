import { Building2, History, Wrench } from 'lucide-react';
import { landingImage } from '@/lib/landingImage';
import type { Benefit, FeaturePageContent, ImageScreenshot, Step } from './featurePageTypes';

export const content: FeaturePageContent = {
  benefitsTitle: 'Each machine has an owner',
  benefitsDescription:
    'Customer records hold contact details and a list of the machines your shop services.',
  stepsTitle: 'Link machines to a customer',
  stepsDescription: 'Add a customer, link machines, filter jobs by owner.',
  showcaseTitle: 'Customers and machines',
  showcaseDescription:
    'Customer records sit with the equipment you service for them.',
  showcaseClassName: 'bg-muted/30',
  ctaTitle: 'Link the first customer',
  ctaDescription:
    'Create a free account, add a customer, and attach the first machines.',
  ctaPrimaryText: 'Link the first customer',
};

export const benefits: Benefit[] = [
  {
    icon: Building2,
    title: 'Find equipment by owner',
    description:
      'Open the customer record for contact details and a list of their units.',
  },
  {
    icon: History,
    title: 'Check service history',
    description:
      'Each unit keeps its work orders and completed PM checklists for warranty reviews and audits.',
  },
  {
    icon: Wrench,
    title: 'Report by customer',
    description:
      'Filter jobs by customer when preparing an invoice or a maintenance summary.',
  },
];

export const steps: Step[] = [
  {
    number: 1,
    title: 'Create Customers',
    description:
      'Add customer records with name, contact info, and any custom fields. Organize clients by type or segment as needed.',
  },
  {
    number: 2,
    title: 'Link Equipment',
    description:
      'Assign equipment to customers. Each asset is tied to an owner, so you can filter and report by client. Equipment retains its full service history.',
  },
  {
    number: 3,
    title: 'Track Service',
    description:
      'Work orders and PMs are completed as usual. All activity is recorded on the equipment and, by extension, visible in the context of the owning customer.',
  },
  {
    number: 4,
    title: 'Report by Customer',
    description:
      'Filter work orders, equipment, and reports by customer. Use service history for warranty claims, audits, and client-specific maintenance summaries.',
  },
];

export const showcases: ImageScreenshot[] = [
  {
    kind: 'image',
    imageUrl: landingImage('equipment-list-2026-04.webp'),
    imageAlt:
      'Equipment list view showing all tracked assets. Each piece of equipment can be linked to a customer',
    title: 'Customers & Linked Equipment',
    description:
      'View all customers and their linked equipment. Open a customer to see contact details and every asset you maintain for them. Create and edit customers, then assign equipment.',
  },
  {
    kind: 'image',
    imageUrl: landingImage('team-detail-2026-04.webp'),
    imageAlt:
      'Service team detail page showing team members and the equipment they are responsible for',
    title: 'Service Teams & Customer Equipment',
    description:
      'Assign service teams to customer equipment so the right technicians receive work orders. Each team member sees only the assets they are responsible for, keeping customer data organized and access controlled.',
  },
];
