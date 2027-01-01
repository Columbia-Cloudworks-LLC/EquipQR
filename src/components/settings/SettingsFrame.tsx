import { useEffect, useState, type CSSProperties, type PropsWithChildren } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ChevronDown, Menu, Moon, Search, Sun } from 'lucide-react';
import { useOrganization } from '@/contexts/OrganizationContext';
import { useSidebar } from '@/components/ui/sidebar-context';
import { AppSidebar } from '@/routes/lazyDashboardPages';
import { useAuth } from '@/hooks/useAuth';
import { resolveSidebarColor, sidebarInk } from '@/lib/sidebarColor';
import UserProfileMenu from '@/components/layout/UserProfileMenu';
import Logo from '@/components/ui/Logo';
import { ShopSearch } from '@/features/shop-search/ShopSearch';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Sheet, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { SettingsNav } from './SettingsNav';
import {
  DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem,
} from '@/components/ui/dropdown-menu';
import { personalItems, searchItems, isShopAdmin, selectedSettingsPath, organizationItems, type SettingsItem } from './settingsRoutes';
import { confirmSettingsNavigation } from './useSettingsDraft';
import './settings.css';

function SettingsSearch() {
  const [open, setOpen] = useState(false);
  const { currentOrganization } = useOrganization();
  const navigate = useNavigate();

  useEffect(() => {
    function openSearch(event: KeyboardEvent) {
      if (
        event.key !== '/' ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        event.defaultPrevented ||
        document.querySelector('[role="dialog"],[role="alertdialog"]') ||
        (event.target instanceof HTMLElement &&
          event.target.closest('input,textarea,select,[contenteditable]'))
      )
        return;
      event.preventDefault();
      setOpen(true);
    }
    window.addEventListener('keydown', openSearch);
    return () => window.removeEventListener('keydown', openSearch);
  }, []);

  const groups = [
    { label: 'My account', items: personalItems },
    { label: currentOrganization?.name ?? 'Organization', items: searchItems(currentOrganization) },
  ];

  return (
    <>
      <button
        type="button"
        className="settings-search"
        onClick={() => setOpen(true)}
        aria-label="Search settings"
      >
        <Search size={16} aria-hidden />
        <span className="sm:hidden">Settings</span>
        <span className="hidden sm:block">Search settings</span>
        <kbd className="ml-auto hidden rounded border border-white/15 px-1.5 md:block">/</kbd>
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="gap-0 overflow-hidden rounded-xl p-0 shadow-xl">
          <DialogTitle className="sr-only">Search settings</DialogTitle>
          <DialogDescription className="sr-only">
            Find a setting for yourself or your current organization.
          </DialogDescription>
          <Command
            filter={(name, term, keywords = []) => {
              const text = [name, ...keywords].join(' ').toLowerCase();
              return term
                .trim()
                .toLowerCase()
                .split(/\s+/)
                .every(word => text.includes(word))
                ? 1
                : 0;
            }}
          >
            <CommandInput placeholder="Search settings" aria-label="Find settings" className="pr-8" />
            <CommandList>
              <CommandEmpty>No matching settings</CommandEmpty>
              {groups.map(
                ({ label, items }, i) =>
                  items.length > 0 && (
                    <CommandGroup key={i} heading={label}>
                      {items.map(({ label: name, to, icon: Icon, keywords }) => (
                        <CommandItem
                          className="gap-3 px-3 py-3"
                          key={to}
                          value={name}
                          keywords={keywords.split(' ')}
                          onSelect={() => {
                            if (!confirmSettingsNavigation()) return;
                            setOpen(false);
                            navigate(to);
                          }}
                        >
                          <Icon size={16} aria-hidden />
                          {name}
                        </CommandItem>
                      ))}
                    </CommandGroup>
                  ),
              )}
            </CommandList>
          </Command>
        </DialogContent>
      </Dialog>
    </>
  );
}

function SectionMenu({ name, items, active }: { name: string; items: SettingsItem[]; active: string }) {
  const selected = items.some(item => item.to === active);
  if (items.length === 1) return <Link to={items[0].to} aria-current={selected ? 'page' : undefined}>{items[0].label}</Link>;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="flex min-h-11 items-center gap-1 border-b-2 border-transparent text-muted-foreground data-[selected=true]:border-primary data-[selected=true]:text-foreground"
        data-selected={selected}>
        {name}<ChevronDown size={14} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        {items.map(({ to, label, icon: Icon }) => (
          <DropdownMenuItem key={to} asChild>
            <Link to={to} aria-current={active === to ? 'page' : undefined} className="min-h-11 gap-2 aria-[current=page]:font-bold"><Icon size={16} />{label}</Link>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export default function SettingsFrame({ children, embedded }: PropsWithChildren<{ embedded?: boolean }>) {
  const { pathname, hash } = useLocation();
  const { currentOrganization: org } = useOrganization();
  const { user } = useAuth();
  const { isMobile } = useSidebar();
  const [menuOpen, setMenuOpen] = useState(false);
  const [light, setLight] = useState(false);
  const accent = resolveSidebarColor(user?.user_metadata?.sidebar_color, org?.backgroundColor);
  const key = [user?.id, org?.id, org?.userRole, org?.isSupportAccess, org?.userStatus].join('/');
  useEffect(() => {
    setMenuOpen(false);
    const main = document.getElementById('main-content');
    main?.scrollTo?.({ top: 0 });
    if (document.activeElement !== document.body) main?.focus({ preventScroll: true });
  }, [pathname, hash, key]);

  if (embedded) {
    const active = selectedSettingsPath(pathname, hash);
    return (
      <div className="settings-surface min-h-full" data-light={light}
        style={{ '--settings-accent': accent, '--settings-ink': sidebarInk(accent) } as CSSProperties}>
        <nav aria-label="Settings" className="flex flex-wrap items-center gap-x-3 border-b px-3 text-xs font-medium sm:gap-x-5 sm:px-6 sm:text-sm">
          <SectionMenu name="My account" items={personalItems} active={active} />
          {org && <SectionMenu name="Organization" items={organizationItems(org)} active={active} />}
          <div className="ml-auto flex items-center">
            <SettingsSearch key={key} />
            <button type="button" className="grid size-11 place-items-center rounded-lg hover:bg-accent"
              aria-label={light ? 'Use dark settings theme' : 'Use light settings theme'}
              onClick={() => setLight(value => !value)}>
              {light ? <Moon size={17} /> : <Sun size={17} />}
            </button>
          </div>
        </nav>
        <div key={key}>{children}</div>
      </div>
    );
  }

  return (
    <div
      className="settings-frame"
      style={{ '--settings-accent': accent, '--settings-ink': sidebarInk(accent) } as CSSProperties}
      onClickCapture={event => {
        if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0) return;
        const link = event.target instanceof Element ? event.target.closest('a') : null;
        if (!link || link.target === '_blank' || link.hasAttribute('download')) return;
        setMenuOpen(false);
      }}
    >
      {isMobile && <AppSidebar />}
      <header className="settings-header">
        <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
          <SheetTrigger
            className="grid size-10 shrink-0 place-items-center lg:hidden"
            aria-label="Open settings menu"
          >
            <Menu size={20} aria-hidden />
          </SheetTrigger>
          <SheetContent side="left" className="w-[min(90vw,300px)] p-0 pt-6">
            <SheetTitle className="sr-only">Settings</SheetTitle>
            <SheetDescription className="sr-only">My account and organization</SheetDescription>
            <SettingsNav />
          </SheetContent>
        </Sheet>
        <Link
          to="/dashboard"
          className="flex items-center gap-2 text-xl font-bold"
          aria-label="EquipQR dashboard"
        >
          <Logo title="" size="sm" className="text-[#ffbf19] [&_*]:fill-current" />
          <span className="hidden md:block">EquipQR</span>
        </Link>
        <span className="hidden border-white/20 text-sm sm:block md:border-l md:pl-4">Settings</span>
        <div className="ml-auto flex items-center gap-1 sm:gap-3 lg:flex-1">
          <SettingsSearch key={key} />
          <button
            type="button"
            className="grid size-9 shrink-0 place-items-center rounded-lg hover:bg-white/10"
            aria-label={light ? 'Use dark settings theme' : 'Use light settings theme'}
            onClick={() => setLight(value => !value)}
          >
            {light ? <Moon size={17} /> : <Sun size={17} />}
          </button>
          <ShopSearch />
          <UserProfileMenu />
        </div>
      </header>
      <div className="hidden min-h-0 lg:block">
        <SettingsNav />
      </div>
      <div className="settings-surface" data-light={light}>
        {org && (
          <div className="flex min-w-0 items-center gap-2 border-b bg-card px-4 py-2 text-xs lg:hidden">
            <button
              type="button"
              onClick={() => setMenuOpen(true)}
              className="min-w-0 truncate py-1 font-semibold"
            >
              {org.name}
            </button>
            <span className="ml-auto shrink-0 capitalize text-muted-foreground">
              {org.isSupportAccess ? 'Support' : isShopAdmin(org) ? org.userRole : 'Member'}
            </span>
          </div>
        )}
        <div className="flex min-h-0 flex-1 flex-col" key={key}>
          {children}
        </div>
      </div>
    </div>
  );
}
