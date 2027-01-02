import {
  PackageCheck,
  AlertTriangle,
  Link2,
  ListChecks,
  History,
  Settings2,
} from 'lucide-react';
import { landingImage } from '@/lib/landingImage';
import type { Benefit, Capability, FeaturePageContent, ImageScreenshot, Step } from './featurePageTypes';

export type { Benefit, Capability, Step } from './featurePageTypes';
export type Screenshot = ImageScreenshot;

export const content: FeaturePageContent = {
  benefitsTitle: 'Parts on hand before the job starts',
  benefitsDescription:
    'Track what each location has on hand and which parts a technician used on a job.',
  capabilitiesTitle: 'What inventory tracks',
  capabilitiesDescription:
    'Catalog, transactions, compatibility, and low-stock alerts in one place.',
  stepsTitle: 'Record a parts issue',
  stepsDescription:
    'Receive parts, issue them on a work order, and reorder when stock drops.',
  stepsClassName: 'bg-muted/30',
  showcaseTitle: 'Parts inventory',
  showcaseDescription: 'Stock levels, thresholds, and transaction history on each item.',
  ctaTitle: 'Add the first parts',
  ctaDescription:
    'Create a free account and start tracking stock on the next job.',
};

export const capabilities: Capability[] = [
  {
    name: 'Parts Catalog',
    description: 'Record each part’s SKU, description, shelf location and default unit cost.',
    icon: ListChecks,
  },
  {
    name: 'Transaction History',
    description: 'Track every receipt, issue, and adjustment with a full audit trail. Know who moved what and when.',
    icon: History,
  },
  {
    name: 'Compatibility Rules',
    description: 'Define which parts fit which equipment. Link inventory items to specific makes, models, or equipment types.',
    icon: Link2,
  },
  {
    name: 'Low Stock Alerts',
    description: 'Set a low-stock threshold for each item. Check the flags in the inventory list before placing an order.',
    icon: AlertTriangle,
  },
  {
    name: 'Equipment Linking',
    description: 'Associate inventory items with equipment for quick lookup during work orders and PM tasks.',
    icon: Settings2,
  },
];

export const benefits: Benefit[] = [
  {
    icon: PackageCheck,
    title: 'Check a shelf count',
    description:
      'The transaction history shows receipts, issues, and adjustments for each item.',
  },
  {
    icon: AlertTriangle,
    title: 'Set a reorder point',
    description:
      'Choose a threshold for each item. A low-stock flag shows when the count reaches it.',
  },
  {
    icon: Link2,
    title: 'Check which parts fit',
    description:
      'Set compatibility by make and model or by unit. Technicians can add a matching part directly to the work order.',
  },
];

export const steps: Step[] = [
  {
    number: 1,
    title: 'Add Inventory Items',
    description:
      'Enter the part name, SKU and quantity on hand. Add a shelf location and set the low-stock threshold.',
  },
  {
    number: 2,
    title: 'Record Transactions',
    description:
      'Log receipts when stock arrives, issues when parts are used, and adjustments for counts or corrections. Every change is tracked with timestamp and user.',
  },
  {
    number: 3,
    title: 'Link to Equipment',
    description:
      'Define compatibility rules so the right parts show up for each equipment type. Use Part Lookup and alternates when creating work orders to pull from inventory quickly.',
  },
  {
    number: 4,
    title: 'Stay Ahead of Stockouts',
    description:
      'Check the inventory list for low-stock items. Review recent issues and receipts to decide how much to reorder.',
  },
];

export const showcases: Screenshot[] = [
  {
    kind: 'image',
    imageUrl: landingImage('inventory-list-2026-04.webp'),
    imageAlt: 'Inventory list view showing parts with stock levels, SKUs, and low stock indicators',
    title: 'Inventory List View',
    description:
      'Browse all inventory items with part numbers, descriptions, current stock levels, and low-stock indicators. Filter, sort, and search to find what you need quickly.',
  },
  {
    kind: 'image',
    imageUrl: landingImage('inventory-item-detail-2026-04.webp'),
    imageAlt: 'Inventory item detail page showing stock quantity, threshold, unit cost, and transaction history tabs',
    title: 'Item Detail & Stock Information',
    description:
      'Open any item to see full details: quantity on hand, low stock threshold, unit cost, compatibility rules, and a complete transaction history. Adjust stock and add receipts from one place.',
  },
];
