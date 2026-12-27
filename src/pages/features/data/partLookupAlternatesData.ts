import { Search, Zap, GitCompare, DollarSign, Layers, BookOpen, Link2 } from 'lucide-react';
import { landingImage } from '@/lib/landingImage';
import type { Benefit, Capability, FeaturePageContent, ImageScreenshot, Step } from './featurePageTypes';

export const content: FeaturePageContent = {
  benefitsTitle: 'Use what is on the shelf',
  benefitsDescription:
    'When a preferred part is out of stock, check approved alternates before placing another order.',
  capabilitiesTitle: 'What lookup covers',
  capabilitiesDescription:
    'Compare part numbers and find substitutes in your inventory.',
  stepsTitle: 'Find an approved substitute',
  stepsDescription:
    'Search a number, compare alternates, use the one you have on the job.',
  stepsClassName: 'bg-muted/30',
  showcaseTitle: 'Part lookup',
  showcaseDescription:
    'Search by part number or SKU. Check recorded stock and unit costs for the parts your shop has linked.',
  ctaTitle: 'Search the first part number',
  ctaDescription:
    'Create a free account and search your inventory for the next substitute.',
  ctaClassName: 'bg-muted/30',
};

export const benefits: Benefit[] = [
  {
    icon: Zap,
    title: 'Search the catalog',
    description:
      'Enter the first few characters of a part number or SKU to find matching inventory and alternate groups.',
  },
  {
    icon: GitCompare,
    title: 'Choose a substitute',
    description:
      'Group interchangeable parts so a technician can select an approved replacement on the work order.',
  },
  {
    icon: DollarSign,
    title: 'Compare stock and cost',
    description:
      'Check the quantity and price of each option before issuing a part or ordering more.',
  },
];

export const capabilities: Capability[] = [
  {
    name: 'Part Number Search',
    description:
      'If the end of a number has worn off, start with the characters you can read. Compare the full numbers in the results.',
    icon: Search,
  },
  {
    name: 'Alternate Groups',
    description:
      'Define groups of interchangeable parts. When one is out of stock, quickly see approved alternates and swap without guesswork.',
    icon: Layers,
  },
  {
    name: 'Cross-Reference',
    description:
      'Link OEM, aftermarket, and manufacturer part numbers. Look up by any number and see all related parts in one place.',
    icon: Link2,
  },
  {
    name: 'Stock Availability',
    description:
      'Check the quantity on hand and look for a shelf location on the inventory record.',
    icon: Search,
  },
  {
    name: 'Check before ordering',
    description:
      'Compare recorded alternate part numbers with your shop’s inventory and confirm the supplier’s current price before ordering.',
    icon: BookOpen,
  },
];

export const steps: Step[] = [
  {
    number: 1,
    title: 'Search by Part Number',
    description:
      'In Part Lookup, enter a part number, SKU or external ID. Use the beginning of the number if you only have part of it.',
  },
  {
    number: 2,
    title: 'View Alternates & Stock',
    description:
      'Check the matching group for substitutes. Compare the quantity on hand and the recorded unit cost before picking a part.',
  },
  {
    number: 3,
    title: 'Use in Work Orders',
    description:
      'Confirm the substitute fits the machine, then record the inventory item you used on the work order.',
  },
  {
    number: 4,
    title: 'Manage Alternate Groups',
    description:
      'Create and maintain alternate groups in the app. Add or remove equivalents, set preferred parts, and keep cross-references up to date. Part Lookup always reflects your latest data.',
  },
];

export const showcases: ImageScreenshot[] = [
  {
    kind: 'image',
    imageUrl: landingImage('part-lookup-2026-04.webp'),
    imageAlt: 'Part Lookup page with search by part number tab and example search suggestions',
    title: 'Search by Part Number or Make/Model',
    description:
      'Search for a number your shop has recorded or switch to Make/Model to look up parts for a particular machine.',
  },
];
