import { Building2, History, Wrench } from 'lucide-react';
import { landingImage } from '@/lib/landingImage';
import type { Benefit, FeaturePageContent, ImageScreenshot, Step } from './featurePageTypes';

export const content: FeaturePageContent = {
  benefitsTitle: 'Each machine has an owner',
  benefitsDescription:
    'On the team page, check the customer’s contact details and the machines your shop services.',
  stepsTitle: 'Link machines to a customer',
  stepsDescription: 'Add a customer, link machines, review each service record.',
  showcaseTitle: 'Customers and machines',
  showcaseDescription:
    'Customer records sit with the equipment you service for them.',
  showcaseClassName: 'bg-muted/30',
  ctaTitle: 'Link the first customer',
  ctaDescription:
    'Create a free account, add a customer, and attach the first machines.',
};

export const benefits: Benefit[] = [
  {
    icon: Building2,
    title: 'Find equipment by owner',
    description:
      'Open a team to find the customer account and the equipment assigned to that team.',
  },
  {
    icon: History,
    title: 'Check service history',
    description:
      'Each unit keeps its work orders and completed PM checklists for warranty reviews and audits.',
  },
  {
    icon: Wrench,
    title: 'Prepare a service summary',
    description:
      'Open a machine’s work orders to check completed repairs before billing.',
  },
];

export const steps: Step[] = [
  {
    number: 1,
    title: 'Create Customers',
    description:
      'Enter the customer’s name and contact information so the shop knows who to call about a repair.',
  },
  {
    number: 2,
    title: 'Link Equipment',
    description:
      'Link a team to the customer in team settings. Select that team when you add or edit a machine.',
  },
  {
    number: 3,
    title: 'Track Service',
    description:
      'Open a machine to review its repair orders and completed maintenance checklists.',
  },
  {
    number: 4,
    title: 'Review the service record',
    description:
      'Check the work order dates, completed checklists and parts used before sharing a service summary.',
  },
];

export const showcases: ImageScreenshot[] = [
  {
    kind: 'image',
    imageUrl: landingImage('equipment-list-2026-04.webp'),
    imageAlt:
      'Equipment list with service status and team assignments',
    title: 'Equipment list',
    description:
      'Find the machine in Equipment, open its record and check the assigned team.',
  },
  {
    kind: 'image',
    imageUrl: landingImage('team-detail-2026-04.webp'),
    imageAlt:
      'Service team detail page showing team members and the equipment they are responsible for',
    title: 'Service Teams & Customer Equipment',
    description:
      'Open the team to review the technicians and machines assigned to that customer.',
  },
];
