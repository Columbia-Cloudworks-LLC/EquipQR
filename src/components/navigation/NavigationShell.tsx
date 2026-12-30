import { lazy, Suspense, useEffect, useRef, useState, type PropsWithChildren, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Menu, ScanLine } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/hooks/useAuth';
import { useOrganization } from '@/contexts/OrganizationContext';
import { useSidebar } from '@/components/ui/sidebar-context';
import { Button } from '@/components/ui/button';
import { PageSkeleton } from '@/components/ui/PageSkeleton';
import ContextBreadcrumb from '@/components/layout/ContextBreadcrumb';
import UserProfileMenu from '@/components/layout/UserProfileMenu';
import { isSettingsPath, isShopAdmin } from '@/components/settings/settingsRoutes';
import { useInventoryAccess } from '@/features/inventory/hooks/useInventoryAccess';
import { useTeamMembership } from '@/features/teams/hooks/useTeamMembership';
import { canAccessScopedReportsExport } from '@/features/work-orders/utils/workOrderExportAccess';
import { ShopSearch } from '@/features/shop-search/ShopSearch';
import { usePaperworkAccess } from '@/features/finished-paperwork/usePaperworkAccess';
import { resolveSidebarColor, sidebarInk } from '@/lib/sidebarColor';
import { useCookieConsent } from '@/contexts/CookieConsentContext';
import { GoogleReviewPrompt } from '@/features/reviews/components/GoogleReviewPrompt';
import { defaultOrder, destinations, sections, type Layout } from './navigation';
import { navigationKey, useNavigationOrder } from './useNavigationOrder';
import { DashboardFooter, MobileTabs, NavigationLinks } from './NavigationLinks';
import { lazyWithRetry } from '@/routes/lazyWithRetry';
import './navigation.css';

const NavigationEditor = lazy(() => import('./NavigationEditor'));
const SettingsFrame = lazyWithRetry(() => import('@/components/settings/SettingsFrame'), 'SettingsFrame');

function SectionNavigation({ parts }: { parts: boolean }) {
  const path = useLocation().pathname.replace(/\/+$/, '');
  const { user } = useAuth();
  const { currentOrganization } = useOrganization();
  const section = (Object.keys(sections) as (keyof typeof sections)[])
    .find(key => sections[key].some(item => item.to === path));
  const paperwork = usePaperworkAccess(section === 'work' ? currentOrganization?.id : undefined, user?.id);
  if (!section || (section === 'parts' && !parts)) return null;
  if (section === 'work' && !paperwork.data) {
    return paperwork.isError ? (
      <Button variant="outline" className="m-3" onClick={() => void paperwork.refetch()}>Retry paperwork access check</Button>
    ) : null;
  }
  return (
    <nav aria-label={destinations[section].label + ' views'} className="device-views">
      {sections[section].map(({ to, label, icon: Icon }) => (
        <Link key={to} to={to} aria-current={path === to ? 'page' : undefined}>
          <Icon size={16} className="hidden sm:block" />{label}
        </Link>
      ))}
    </nav>
  );
}

export default function NavigationShell({ children, notices }: PropsWithChildren<{ notices?: ReactNode }>) {
  const { pathname, hash } = useLocation();
  const { user } = useAuth();
  const { currentOrganization: org } = useOrganization();
  const { isMobile, open, openMobile, setOpenMobile, toggleSidebar } = useSidebar();
  const { teamMemberships, isLoading: loadingMemberships } = useTeamMembership();
  const { canView, isLoading, retryAccess } = useInventoryAccess();
  const { needsConsent } = useCookieConsent();
  const admin = org?.userRole === 'owner' || org?.userRole === 'admin';
  const defaults = defaultOrder({
    parts: canView, admin, shopAdmin: isShopAdmin(org),
    reports: canAccessScopedReportsExport(admin, teamMemberships),
  });
  // Keep the target layout stable while a tablet changes orientation.
  const [editing, setEditing] = useState<Layout>();
  const layout = isMobile ? 'mobile' : 'desktop';
  const key = navigationKey(user?.id ?? '', org?.id ?? '', editing ?? layout);
  const prefs = useNavigationOrder(key, editing ?? layout, defaults);
  const color = resolveSidebarColor(user?.user_metadata?.sidebar_color, org?.backgroundColor);
  const highlight = { backgroundColor: color, color: sidebarInk(color) };
  const common = { order: prefs.order, highlight };
  const menuButton = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const main = useRef<HTMLElement>(null);
  const showMenu = isMobile && openMobile;
  const ready = !!org && !!user && !isLoading && !loadingMemberships;

  useEffect(() => {
    setOpenMobile(false);
  }, [pathname, hash, setOpenMobile, isMobile, org?.id]);

  useEffect(() => {
    setEditing(undefined);
    main.current?.scrollTo?.({ top: 0 });
  }, [pathname, hash, org?.id, user?.id]);

  useEffect(() => {
    if (!showMenu) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented && !editing) {
        setOpenMobile(false);
        menuButton.current?.focus();
      }
    };
    if (!editing) menu.current?.focus();
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, [showMenu, editing, setOpenMobile]);

  const close = () => {
    setOpenMobile(false);
    menuButton.current?.focus();
  };
  const customize = ready ? () => setEditing(layout) : undefined;
  const finish = () => {
    setEditing(undefined);
    if (showMenu) close();
  };
  const settings = isSettingsPath(pathname);
  return (
    <div className="device-shell">
      {!needsConsent && <GoogleReviewPrompt />}
      {!isMobile && (
        <aside className="shrink-0 border-r print:hidden" style={{ width: open ? '15rem' : '4.25rem' }}>
          <NavigationLinks {...common} key={pathname} collapsed={!open} toggle={toggleSidebar}
            customize={customize} retryParts={retryAccess} />
        </aside>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="device-header">
          {isMobile && <Button ref={menuButton} variant="ghost" size="icon" className="size-11 shrink-0"
            aria-label="Menu" aria-expanded={showMenu} aria-controls={showMenu ? 'workspace-menu' : undefined}
            onClick={toggleSidebar}><Menu /></Button>}
          <div className="flex min-w-0 flex-1"><ContextBreadcrumb compact /></div>
          <ShopSearch />
          {!isMobile && <Button asChild className="h-10 shrink-0 bg-[#ffbf19] font-semibold text-black hover:bg-[#ffd15b]">
            <Link to={destinations.scan.to} aria-current={pathname === destinations.scan.to ? 'page' : undefined}><ScanLine /> Scan QR</Link>
          </Button>}
          <UserProfileMenu className="size-11 shrink-0" separateNotifications />
        </header>
        <div className="relative flex min-h-0 flex-1 flex-col">
          {showMenu && (
            <div id="workspace-menu" ref={menu} tabIndex={-1} className="absolute inset-0 z-fixed outline-none">
              <NavigationLinks mobile {...common} close={close} customize={customize} retryParts={retryAccess} />
            </div>
          )}
          {notices}
          <main ref={main} id="main-content" tabIndex={-1} inert={showMenu}
            className="device-content min-w-0 flex-1 overflow-auto outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
            <Suspense fallback={<PageSkeleton />}>
              {settings ? <SettingsFrame embedded>{children}</SettingsFrame> : (
                <>
                  <SectionNavigation parts={canView} />
                  {children}
                </>
              )}
            </Suspense>
          </main>
        </div>
        {isMobile ? <MobileTabs order={prefs.order} close={showMenu ? close : undefined} pending={isLoading} /> : <DashboardFooter />}
      </div>
      {editing && <Suspense fallback={null}>
        <NavigationEditor key={key + JSON.stringify(defaults)} layout={editing} highlight={highlight}
          persistent={prefs.canUsePreferences} defaults={defaults} initial={prefs.order} cancel={finish}
          save={order => {
            const persisted = prefs.save(order);
            finish();
            if (persisted) toast.success('Order saved on this device');
            else toast.info('Order applied for this visit only. Browser storage is unavailable.');
          }} />
      </Suspense>}
    </div>
  );
}
