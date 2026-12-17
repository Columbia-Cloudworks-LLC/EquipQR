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
  ctaPrimaryText: 'Print the first labels',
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
      'Use your phone camera or the in-app QR scanner to scan an EquipQR label. Other asset tags need an EquipQR sticker alongside them. The scan opens that equipment or item page. Public links skip login when you configure them that way.',
  },
  {
    number: 3,
    title: 'View Details & History',
    description:
      'Access specs, maintenance history, active work orders, and linked documents. Create or accept work orders from the same screen when signed in.',
  },
];

export const showcases: Screenshot[] = [
  {
    kind: 'image',
    imageUrl: landingImage('equipment-qr-code-modal-2026-04.webp'),
    imageAlt: 'EquipQR Equipment QR Code modal showing scannable QR code with equipment URL and download options',
    title: 'Equipment QR Codes',
    description:
      'Each piece of equipment gets its own unique QR code. Technicians scan the code with any smartphone camera to open equipment details, maintenance history, and active work orders. No app download required.',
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
