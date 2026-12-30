import {
  ArrowLeftRight, ClipboardCheck, ClipboardList, ClipboardSignature, FileSignature, FileText,
  FolderLock, Forklift, Home, KeyRound, Landmark, Layers, Map, ScanLine, Search, Truck, Users,
  Warehouse, Wrench, Files, type LucideIcon,
} from 'lucide-react';
import { isSettingsPath } from '@/components/settings/settingsRoutes';

function destination(label: string, slug: string, icon: LucideIcon) {
  return { label, to: '/dashboard' + slug, icon };
}

export const destinations = {
  home: destination('Home', '', Home),
  work: destination('Work orders', '/work-orders', ClipboardList),
  equipment: destination('Equipment', '/equipment', Forklift),
  parts: destination('Parts', '/inventory', Warehouse),
  teams: destination('Teams', '/teams', Users),
  reports: destination('Reports', '/reports', FileText),
  scan: destination('Scan', '/scan', ScanLine),
  pm: destination('PM templates', '/pm-templates', ClipboardCheck),
  checkIns: destination('Daily check-ins', '/operator-check-ins', ClipboardSignature),
  quickForms: destination('Quick forms', '/quick-forms', FileSignature),
  acquisitions: destination('Acquisitions & sales', '/acquisitions', ArrowLeftRight),
  rentals: destination('Rentals & returns', '/rentals', KeyRound),
  transport: destination('Delivery & transport', '/transport', Truck),
  financing: destination('Financing & liens', '/financing', Landmark),
  documents: destination('Private documents', '/private-evidence', FolderLock),
};
export type Destination = keyof typeof destinations;
export const groups = {
  forms: { label: 'Forms & checklists', icon: Files },
  fleet: { label: 'Fleet operations', icon: Wrench },
};
export type Group = keyof typeof groups;

export const sections = {
  work: [destination('Work order list', '/work-orders', ClipboardList),
    destination('Finished paperwork', '/finished-paperwork', ClipboardCheck)],
  equipment: [destination('Equipment list', '/equipment', Forklift), destination('Fleet map', '/fleet-map', Map)],
  parts: [destination('Inventory', '/inventory', Warehouse), destination('Part lookup', '/part-lookup', Search),
    destination('Part alternates', '/alternate-groups', Layers)],
};

export function matchesPath(path: string, root: string) {
  return path === root || (root !== '/dashboard' && path.startsWith(root + '/'));
}

export function activeDestination(pathname: string) {
  const path = pathname.replace(/\/+$/, '');
  if (isSettingsPath(path)) return 'settings';
  if (matchesPath(path, '/dashboard/support')) return 'help';
  if (path === '/dashboard/notifications') return 'notifications';
  for (const id of Object.keys(sections) as (keyof typeof sections)[]) {
    if (sections[id].some(({ to }) => matchesPath(path, to))) return id;
  }
  return (Object.keys(destinations) as Destination[]).find(id => matchesPath(path, destinations[id].to));
}

export type Layout = 'desktop' | 'mobile';
export interface NavigationOrder {
  workspace: Destination[];
  tools: Group[];
  forms: Destination[];
  fleet: Destination[];
  // Scan is inserted at render time and is never part of the stored order.
  mobile: Destination[];
}
interface Access {
  parts: boolean;
  reports: boolean;
  admin: boolean;
  shopAdmin: boolean;
}

export function defaultOrder({ parts, reports, admin, shopAdmin }: Access): NavigationOrder {
  const workspace: Destination[] = ['home', 'work', 'equipment'];
  if (parts) workspace.push('parts');
  workspace.push('teams');
  if (reports) workspace.push('reports');
  const tools: Group[] = [];
  if (admin) tools.push('forms');
  if (shopAdmin) tools.push('fleet');
  return {
    workspace, tools,
    forms: admin ? ['pm', 'checkIns', 'quickForms'] : [],
    fleet: shopAdmin ? ['acquisitions', 'rentals', 'transport', 'financing', 'documents'] : [],
    mobile: ['home', 'work', 'equipment', parts ? 'parts' : 'teams'],
  };
}

export function bottomTabs(order: NavigationOrder): Destination[] {
  const [first, second, third, last] = order.mobile;
  return [first, second, 'scan', third, last];
}

export function menuLinks(order: NavigationOrder) {
  return order.workspace.filter(id => !order.mobile.includes(id));
}

// Only reorder authorized entries within their own list. New links retain their
// relative default order. Unknown, revoked, duplicated and fixed IDs drop out.
function reconcile<T extends string>(defaults: T[], saved: unknown): T[] {
  if (!Array.isArray(saved)) return defaults;
  const allowed = new Set(defaults);
  const result: T[] = [];
  for (const id of saved) if (allowed.delete(id)) result.push(id);
  return [...result, ...allowed];
}

export function readOrder(defaults: NavigationOrder, raw: string | null, layout: Layout): NavigationOrder {
  if (!raw) return defaults;
  let saved: Partial<NavigationOrder>;
  try {
    saved = JSON.parse(raw);
  } catch {
    return defaults;
  }
  if (!saved || typeof saved !== 'object') return defaults;
  if (layout === 'mobile') return { ...defaults, mobile: reconcile(defaults.mobile, saved.mobile) };
  return {
    ...defaults,
    workspace: reconcile(defaults.workspace, saved.workspace),
    tools: reconcile(defaults.tools, saved.tools),
    forms: reconcile(defaults.forms, saved.forms),
    fleet: reconcile(defaults.fleet, saved.fleet),
  };
}

export function serializeOrder({ mobile, workspace, tools, forms, fleet }: NavigationOrder, layout: Layout) {
  return JSON.stringify(layout === 'mobile' ? { mobile } : { workspace, tools, forms, fleet });
}
