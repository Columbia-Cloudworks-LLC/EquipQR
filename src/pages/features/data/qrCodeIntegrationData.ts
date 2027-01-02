import { ScanLine, Smartphone, Tags } from 'lucide-react';
import { landingImage } from '@/lib/landingImage';
import type { Benefit, FeaturePageContent, ImageScreenshot, Step } from './featurePageTypes';

type Screenshot = ImageScreenshot;

export const content: FeaturePageContent = {
  benefitsTitle: 'One scan opens the machine',
  benefitsDescription:
    'The label opens the right record even when a technician cannot read the serial plate.',
  stepsTitle: 'Label a machine and scan it',
  stepsDescription: 'Print labels, stick them on machines, scan on the job.',
  showcaseTitle: 'QR labels',
  showcaseDescription:
    'Print from the equipment record. Scan with any phone camera.',
  showcaseClassName: 'bg-muted/30',
  ctaTitle: 'Print the first labels',
  ctaDescription:
    'Create a free account, generate labels, and stick them on the fleet.',
};

export const benefits: Benefit[] = [
  {
    icon: ScanLine,
    title: 'Scan the sticker',
    description:
      'Use a phone camera to see the unit, its service history, and open jobs.',
  },
  {
    icon: Smartphone,
    title: 'Check scan history',
    description:
      'Review recorded scans and link a visit to a work order check-in or completed PM.',
  },
  {
    icon: Tags,
    title: 'Print labels',
    description:
      'Choose a label size for a machine, parts bin, or inventory item and print it from the record.',
  },
];

export const steps: Step[] = [
  {
    number: 1,
    title: 'Generate QR Labels',
    description:
      'From the equipment or inventory detail view, generate a QR code. Print labels at your preferred size and apply them to assets, bins, or parts.',
  },
  {
    number: 2,
    title: 'Scan in the Field',
    description:
      'Use your phone camera or the in-app QR scanner to scan an EquipQR label. Keep existing asset tags and add an EquipQR label alongside them. Sign in to see private records. A tag alone does not grant access to shop work orders.',
  },
  {
    number: 3,
    title: 'View Details & History',
    description:
      'Check the latest preventive maintenance and active work orders on the scan screen. Open the machine in the dashboard for its full service history.',
  },
];

export const showcases: Screenshot[] = [
  {
    kind: 'image',
    imageUrl: landingImage('equipment-qr-code-modal-2026-04.webp'),
    imageAlt: 'EquipQR Equipment QR Code modal showing scannable QR code with equipment URL and download options',
    title: 'Equipment QR Codes',
    description:
      'A phone camera opens the machine’s scan page. Sign in to see current work and the most recent maintenance.',
  },
  {
    kind: 'image',
    imageUrl: landingImage('equipment-list-2026-04.webp'),
    imageAlt: 'EquipQR Equipment list showing QR code buttons on each equipment card with team assignments and last maintenance dates',
    title: 'Quick Access from Equipment List',
    description:
      'Every equipment card includes a QR code button. View, download, or print QR codes from your equipment list without opening each detail page.',
  },
];
