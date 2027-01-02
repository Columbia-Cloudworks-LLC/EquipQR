import { Camera, QrCode, Receipt, UserCircle } from 'lucide-react';
import type { Benefit } from '@/pages/features/data/featurePageTypes';

export const repairShopWorkflows: Benefit[] = [
  {
    icon: QrCode,
    title: 'Scan at the counter',
    description:
      'Scan the sticker at drop-off to check the machine’s service history on your phone.',
  },
  {
    icon: Camera,
    title: 'Photos on the work order',
    description:
      'Attach photos of damage, work in progress and the finished repair to the same job.',
  },
  {
    icon: UserCircle,
    title: 'Who owns the machine',
    description:
      'Open the customer record to see which units you serviced and when they are due back.',
  },
  {
    icon: Receipt,
    title: 'QuickBooks invoicing',
    description:
      'Export the completed job to QuickBooks Online as an unsent invoice for the linked customer. The invoice includes labor and parts.',
  },
];
