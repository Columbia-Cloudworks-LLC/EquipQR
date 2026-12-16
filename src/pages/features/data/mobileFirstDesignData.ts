import { WifiOff, Hand, MonitorSmartphone } from 'lucide-react';
import { landingImage } from '@/lib/landingImage';
import type { Benefit, FeaturePageContent, ImageGridScreenshot, Step } from './featurePageTypes';

export const content: FeaturePageContent = {
  benefitsTitle: 'The shop floor runs on a phone',
  benefitsDescription:
    'A technician can update a job on a phone and return to the same record on a larger screen.',
  stepsTitle: 'Take a job into the field',
  stepsDescription: 'Log in on a phone, work the job, pick it up later on another screen.',
  showcaseTitle: 'Mobile work orders',
  showcaseDescription: 'Work orders, details, and PM checklists sized for a phone.',
  showcaseClassName: 'bg-muted/30',
  ctaTitle: 'Open EquipQR on a phone',
  ctaDescription:
    'Create a free account and run the next job from a phone.',
  ctaPrimaryText: 'Open EquipQR on a phone',
};

export const benefits: Benefit[] = [
  {
    icon: WifiOff,
    title: 'Work when the signal drops',
    description:
      'Open saved equipment, jobs, and checklists in the same browser. Check pending changes when you reconnect.',
  },
  {
    icon: Hand,
    title: 'Scan at the machine',
    description:
      'Scan the label, enter a reading, and check off inspection items using touch controls.',
  },
  {
    icon: MonitorSmartphone,
    title: 'Review at the desk',
    description:
      'After the phone syncs, the office can review the job from a desktop browser.',
  },
];

export const steps: Step[] = [
  {
    number: 1,
    title: 'Access Anywhere',
    description:
      'Log in from your phone, tablet, or computer. The same data and features are available. The layout fits the screen you\'re on.',
  },
  {
    number: 2,
    title: 'Work Offline When Needed',
    description:
      'Open the records you need while online. With no signal, use the saved copy and complete your PM checklists. Reconnect and confirm that each change synced.',
  },
  {
    number: 3,
    title: 'Use Touch-Optimized Flows',
    description:
      'Scan QR codes, fill forms, complete checklists, and add parts from your phone. Large tap targets and simple navigation keep field use quick and error-free.',
  },
  {
    number: 4,
    title: 'Pick up on another device',
    description:
      'Start on a phone in the field and pick up on a tablet or desktop later. Your account, org, and data stay in sync across all devices.',
  },
];

export const showcases: ImageGridScreenshot[] = [
  {
    kind: 'image-grid',
    images: [
      {
        imageUrl: landingImage('mobile-work-orders-2026-04.webp'),
        imageAlt: 'Mobile work orders list showing scan-created and in-progress work orders',
      },
      {
        imageUrl: landingImage('mobile-work-order-detail-2026-04.webp'),
        imageAlt: 'Mobile work order detail showing equipment, location, team, and PM checklist status',
      },
      {
        imageUrl: landingImage('mobile-pm-checklist-2026-04.webp'),
        imageAlt: 'Mobile PM checklist with completed sections for excavator preventative maintenance',
      },
    ],
    title: 'Mobile Work Orders & PM Checklists',
    description:
      'View and complete work orders on any phone. PM checklists are easy to work through with large touch-friendly controls. See work order status, equipment details, team assignment, and checklist progress, all on one screen.',
  },
];
