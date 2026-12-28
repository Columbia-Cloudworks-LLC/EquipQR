import {
  Bell,
  ClipboardList,
  ContactRound,
  Database,
  Headset,
  History,
  KeyRound,
  LayoutGrid,
  LockKeyhole,
  MapPin,
  Palette,
  Plug,
  ShieldCheck,
  UserRound,
  UsersRound,
  Warehouse,
  type LucideIcon,
} from 'lucide-react';
import type { SessionOrganization } from '@/types/session';
import {
  ORGANIZATION_AUDIT_LOG_PATH,
  ORGANIZATION_INTEGRATIONS_PATH,
  ORGANIZATION_MEMBERS_PATH,
  ORGANIZATION_SETTINGS_PATH,
} from '@/features/organization/constants/routes';

export const accountPath = '/dashboard/settings';
const shop = ORGANIZATION_SETTINGS_PATH;
export const orgLinks = {
  overview: shop,
  edit: shop + '#edit',
  inventory: shop + '#inventory',
  color: shop + '#color',
  gps: shop + '#gps',
  members: ORGANIZATION_MEMBERS_PATH,
  integrations: ORGANIZATION_INTEGRATIONS_PATH,
  data: shop + '#data',
  audit: ORGANIZATION_AUDIT_LOG_PATH,
  support: shop + '#support',
  ownership: shop + '#ownership',
  access: shop + '#access',
  requests: '/dashboard/dsr',
};

export type AccountSection = 'profile' | 'security' | 'notifications' | 'privacy';
export function accountSection(hash: string): AccountSection {
  switch (hash) {
    case '#security':
      return 'security';
    case '#notifications':
      return 'notifications';
    case '#privacy':
      return 'privacy';
    default:
      return 'profile';
  }
}

export function isSettingsPath(path: string) {
  return [accountPath, shop, orgLinks.requests, '/dashboard/audit-log'].some(
    root => path === root || path.startsWith(root + '/'),
  );
}

export function isShopAdmin(org: SessionOrganization | null) {
  return (
    !!org &&
    !org.isSupportAccess &&
    (org.userRole === 'owner' || org.userRole === 'admin') &&
    org.userStatus === 'active'
  );
}

export interface SettingsItem {
  label: string;
  to: string;
  icon: LucideIcon;
  keywords: string;
}

export const personalItems: SettingsItem[] = [
  {
    label: 'Profile & display',
    icon: UserRound,
    to: accountPath,
    keywords: 'avatar email name personalization date timezone time zone sidebar color reset delete account',
  },
  {
    label: 'Sign-in & security',
    icon: ShieldCheck,
    to: accountPath + '#security',
    keywords: 'session password login MFA authenticator verification two factor 2fa',
  },
  {
    label: 'Notifications',
    icon: Bell,
    to: accountPath + '#notifications',
    keywords: 'work orders team alerts email',
  },
  {
    label: 'Personal privacy',
    icon: LockKeyhole,
    to: accountPath + '#privacy',
    keywords: 'GPS QR scan location email visibility analytics consent telemetry rights request',
  },
];

const accessItem = {
  label: 'My access',
  icon: ContactRound,
  to: orgLinks.access,
  keywords: 'role membership teams',
};
export function organizationItems(org: SessionOrganization | null): SettingsItem[] {
  if (!org) return [];
  if (!isShopAdmin(org)) {
    return org.userRole === 'member' && !org.isSupportAccess && org.userStatus === 'active'
      ? [{ ...accessItem, keywords: accessItem.keywords + ' leave organization' }]
      : [accessItem];
  }
  const owner = org.userRole === 'owner';
  const items: SettingsItem[] = [
    {
      label: 'Overview',
      icon: LayoutGrid,
      to: shop,
      keywords: 'organization settings profile logo name branding shop defaults',
    },
    {
      label: 'People & access',
      icon: UsersRound,
      to: orgLinks.members,
      keywords: 'members invitations roles permissions import directory QR access requests',
    },
    {
      label: 'Integrations',
      icon: Plug,
      to: orgLinks.integrations,
      keywords: 'Google Workspace Drive QuickBooks Online sync directory folder',
    },
    {
      label: 'Data & privacy',
      icon: Database,
      to: orgLinks.data,
      keywords: 'shop files import parts customers DSR privacy requests' + (owner ? ' export download' : ''),
    },
    {
      label: 'Audit log',
      icon: History,
      to: orgLinks.audit,
      keywords: 'history activity evidence events CSV JSON',
    },
  ];
  if (owner) {
    items.push(
      {
        label: 'Support access',
        icon: Headset,
        to: orgLinks.support,
        keywords: 'temporary grant revoke help',
      },
      {
        label: 'Ownership',
        icon: KeyRound,
        to: orgLinks.ownership,
        keywords: 'transfer delete organization',
      },
    );
  } else {
    items.push({ ...accessItem, keywords: 'leave organization transfer membership' });
  }
  return items;
}

export function searchItems(org: SessionOrganization | null) {
  const items = organizationItems(org);
  if (isShopAdmin(org))
    items.push(
      {
        label: 'Inventory location',
        icon: Warehouse,
        to: orgLinks.inventory,
        keywords: 'address stock parts default warehouse maps',
      },
      { label: 'Sidebar color', icon: Palette, to: orgLinks.color, keywords: 'default branding header' },
      { label: 'QR scan location', icon: MapPin, to: orgLinks.gps, keywords: 'GPS Fleet Map collection' },
      {
        label: 'Privacy requests',
        icon: ClipboardList,
        to: orgLinks.requests,
        keywords: 'DSR cockpit cases',
      },
    );
  return items;
}

export function selectedSettingsPath(pathname: string, hash: string) {
  const path = pathname.replace(/\/+$/, '');
  if (path === accountPath) {
    const section = accountSection(hash);
    return section === 'profile' ? accountPath : accountPath + '#' + section;
  }
  if (path === orgLinks.requests || path.startsWith(orgLinks.requests + '/')) return orgLinks.data;
  if (path === shop || path === shop + '/settings') {
    if (['#support', '#access', '#ownership', '#data'].includes(hash)) return shop + hash;
    return shop;
  }
  return path;
}

export const organizationSections = {
  '#edit': ['Organization profile', 'Manage the name and logo for'],
  '#color': ['Sidebar color', 'Choose the default sidebar color for'],
  '#inventory': ['Inventory location', 'Manage the default stock location for'],
  '#gps': ['QR scan location', 'Review location collection for'],
  '#data': ['Data & privacy', 'Manage records and privacy requests for'],
  '#support': ['Support access', 'Manage temporary support access to'],
  '#ownership': ['Ownership', 'Transfer ownership or close'],
  '#access': ['My access', 'Review your membership in'],
  '': ['Organization Settings', 'Manage'],
};

export type OrganizationSection = keyof typeof organizationSections;
