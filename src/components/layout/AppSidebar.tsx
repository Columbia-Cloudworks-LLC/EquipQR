import { useTeamMembership } from '@/features/teams/hooks/useTeamMembership';
import { canAccessScopedReportsExport } from '@/features/work-orders/utils/workOrderExportAccess';

import React from 'react';
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar";
import { Separator } from "@/components/ui/separator";
import {
  Home,
  Forklift,
  ScanLine,
  ClipboardList,
  Users,
  Map,
  Building,
  FileText,
  ClipboardCheck,
  ClipboardSignature,
  FileSignature,
  FolderLock,
  ArrowLeftRight,
  KeyRound,
  Truck,
  Landmark,
  Warehouse,
  Search,
  Layers,
  Plug,
  Settings,
  LifeBuoy,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Link, useLocation } from "react-router-dom";
import { cn } from "@/lib/utils";
import { useAuth } from "@/hooks/useAuth";
import { resolveSidebarColor, sidebarInk } from "@/lib/sidebarColor";
import { useOrganization } from "@/contexts/OrganizationContext";
import { useSidebar } from "@/components/ui/sidebar-context";
import Logo from "@/components/ui/Logo";
import { ORGANIZATION_INTEGRATIONS_PATH, ORGANIZATION_SETTINGS_PATH } from "@/features/organization/constants/routes";
import { isShopAdmin, orgLinks } from '@/components/settings/settingsRoutes';
import { useInventoryAccess } from "@/features/inventory/hooks/useInventoryAccess";

interface NavigationItem {
  title: string;
  shortTitle?: string;
  url: string;
  icon: LucideIcon;
  adminOnly?: boolean;
  inventoryAccessRequired?: boolean;
}

interface NavigationGroup {
  label: string;
  items: NavigationItem[];
}

const navigationGroups: NavigationGroup[] = [
  {
    label: "Workspace",
    items: [
      { title: "Dashboard", url: "/dashboard", icon: Home },
      { title: "Work Orders", url: "/dashboard/work-orders", icon: ClipboardList },
      { title: "Equipment", url: "/dashboard/equipment", icon: Forklift },
      { title: "Inventory", url: "/dashboard/inventory", icon: Warehouse, inventoryAccessRequired: true },
      { title: "Reports", url: "/dashboard/reports", icon: FileText },
    ],
  },
  {
    label: "Fleet & parts",
    items: [
      { title: "Scan QR", url: "/dashboard/scan", icon: ScanLine },
      { title: "Fleet Map", url: "/dashboard/fleet-map", icon: Map },
      { title: "Part Lookup", url: "/dashboard/part-lookup", icon: Search, inventoryAccessRequired: true },
      { title: "Part Alternates", url: "/dashboard/alternate-groups", icon: Layers, inventoryAccessRequired: true },
    ],
  },
  {
    label: "Shop tools",
    items: [
      { title: "PM Templates", url: "/dashboard/pm-templates", icon: ClipboardCheck, adminOnly: true },
      { title: "Daily Check-Ins", url: "/dashboard/operator-check-ins", icon: ClipboardSignature, adminOnly: true },
      { title: "Acquisitions & sales", url: "/dashboard/acquisitions", icon: ArrowLeftRight, adminOnly: true },
      { title: "Rentals & returns", url: "/dashboard/rentals", icon: KeyRound, adminOnly: true },
      { title: "Delivery & transport", url: "/dashboard/transport", icon: Truck, adminOnly: true },
      { title: "Financing & liens", url: "/dashboard/financing", icon: Landmark, adminOnly: true },
      { title: "Private documents", url: "/dashboard/private-evidence", icon: FolderLock, adminOnly: true },
      { title: "Quick Forms", url: "/dashboard/quick-forms", icon: FileSignature, adminOnly: true },
    ],
  },
  {
    label: "Manage",
    items: [
      { title: "Teams", url: "/dashboard/teams", icon: Users },
      { title: "Organization", url: ORGANIZATION_SETTINGS_PATH, icon: Building },
      { title: "Integrations", url: ORGANIZATION_INTEGRATIONS_PATH, icon: Plug, adminOnly: true },
    ],
  },
];

const accountLinks: NavigationItem[] = [
  { title: "Account settings", shortTitle: "Settings", url: "/dashboard/settings", icon: Settings },
  { title: "Support & tickets", shortTitle: "Support", url: "/dashboard/support", icon: LifeBuoy },
];

const AppSidebar = () => {
  const location = useLocation();
  const { currentOrganization } = useOrganization();
  const { isMobile, setOpenMobile } = useSidebar();

  const handleNavClick = () => {
    if (isMobile) {
      setOpenMobile(false);
    }
  };

  const { user } = useAuth();
  const color = resolveSidebarColor(user?.user_metadata?.sidebar_color, currentOrganization?.backgroundColor);
  const highlight = { backgroundColor: color, color: sidebarInk(color) };

  const showSettings = isShopAdmin(currentOrganization);
  const isAdmin =
    currentOrganization?.userRole === 'owner' ||
    currentOrganization?.userRole === 'admin';
  const { teamMemberships } = useTeamMembership();
  const showReports = canAccessScopedReportsExport(isAdmin, teamMemberships);
  const { canView: canViewInventory, retryAccess } = useInventoryAccess();

  const renderNavItem = (item: NavigationItem) => {
    const isActive =
      item.url === ORGANIZATION_SETTINGS_PATH
        ? location.pathname.startsWith('/dashboard/organization') &&
          !location.pathname.startsWith(ORGANIZATION_INTEGRATIONS_PATH)
        : location.pathname.replace(/\/$/, '') === item.url ||
          (item.url !== '/dashboard' && location.pathname.startsWith(item.url + '/'));
    return (
      <SidebarMenuItem key={item.title}>
        <SidebarMenuButton
          asChild
          style={isActive ? highlight : undefined}
          className={cn(
            "min-h-11 text-sm transition-colors duration-fast md:min-h-9 pointer-coarse:min-h-11",
            isActive && "font-semibold ring-1 ring-inset ring-current/20"
          )}
        >
          <Link aria-label={item.shortTitle ? item.title : undefined} aria-current={isActive ? "page" : undefined} to={item.url === ORGANIZATION_SETTINGS_PATH && !showSettings ? orgLinks.access : item.url} onClick={handleNavClick}>
            <item.icon className="h-4 w-4" />
            <span>{item.shortTitle ?? item.title}</span>
          </Link>
        </SidebarMenuButton>
      </SidebarMenuItem>
    );
  };

  const visibleGroups = navigationGroups
    .map((group) => ({
      label: group.label,
      items: group.items.filter((item) => {
        if (item.url === ORGANIZATION_INTEGRATIONS_PATH && !showSettings) return false;
        if (item.url === '/dashboard/reports' && !showReports) return false;
        if (['/dashboard/private-evidence', '/dashboard/acquisitions', '/dashboard/rentals', '/dashboard/transport', '/dashboard/financing'].includes(item.url) && !showSettings) return false;
        if (item.adminOnly && !isAdmin) return false;
        if (item.inventoryAccessRequired && !canViewInventory && !retryAccess) return false;
        return true;
      }),
    }))
    .filter((group) => group.items.length > 0);

  return (
    <Sidebar variant="inset">
      <div
        className="flex h-full w-full flex-col bg-sidebar group-data-[variant=floating]:rounded-lg group-data-[variant=floating]:border group-data-[variant=floating]:border-sidebar-border group-data-[variant=floating]:shadow"
      >
        <SidebarHeader className="border-b border-sidebar-border px-3 py-2">
          <div className="flex items-center gap-2 px-1 py-1 sm:px-2 sm:py-2">
            <span className="rounded-md p-1" style={highlight}>
              <Logo size="sm" title="" className="[&_*]:fill-current" />
            </span>
            <span className="font-semibold text-base sm:text-lg">EquipQR</span>
          </div>
        </SidebarHeader>

        <SidebarContent className="gap-1 px-2 overflow-x-hidden" role="navigation" aria-label="Main navigation">
          {visibleGroups.map((group, idx) => (
            <React.Fragment key={group.label}>
              {idx > 0 && <Separator className="my-1 opacity-50" />}
              <SidebarGroup className="px-1 py-0">
                <SidebarGroupLabel className="h-8 text-[11px] font-semibold uppercase tracking-widest text-muted-foreground">
                  {group.label}
                </SidebarGroupLabel>
                <SidebarGroupContent>
                  <SidebarMenu>
                    {group.items.map(renderNavItem)}
                  </SidebarMenu>
                </SidebarGroupContent>
              </SidebarGroup>
            </React.Fragment>
          ))}
        </SidebarContent>
        <div className="shrink-0 border-t border-sidebar-border px-3 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
          <SidebarMenu className="grid grid-cols-2 gap-1">
            {accountLinks.map(renderNavItem)}
          </SidebarMenu>
        </div>
      </div>
    </Sidebar>
  );
};

export default AppSidebar;
