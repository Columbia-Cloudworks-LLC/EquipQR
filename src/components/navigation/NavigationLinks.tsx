import { useState, type CSSProperties } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  Activity, BookOpen, Bug, ChevronDown, CircleHelp, Eye, LifeBuoy, PanelLeft,
  Settings, SlidersHorizontal, X,
} from 'lucide-react';
import { legalLinks } from '@/components/layout/legalLinks';
import Logo from '@/components/ui/Logo';
import { ExternalLink } from '@/components/ui/external-link';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel,
  DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useBugReport } from '@/features/tickets/context/BugReportContext';
import { SUPPORT_DOCS_URL } from '@/lib/documentationUrl';
import { APP_VERSION } from '@/lib/version';
import { cn } from '@/lib/utils';
import { activeDestination, bottomTabs, destinations, groups, menuLinks,
  type Destination, type Group, type NavigationOrder } from './navigation';

function LegalItems() {
  return legalLinks.map(({ to, label }) => (
    <DropdownMenuItem key={to} asChild><Link to={to}>{label}</Link></DropdownMenuItem>
  ));
}

const statusUrl = 'https://status.equipqr.app';

export function DashboardFooter() {
  return (
    <footer className="flex min-h-12 shrink-0 flex-wrap items-center justify-between gap-x-4 border-t bg-background px-5 text-xs text-muted-foreground print:hidden">
      <div className="flex flex-wrap items-center gap-x-2">
        <span>© {new Date().getFullYear()} EquipQR®</span>
        <Link to="/releases" className="hover:underline" aria-label={'Release notes, version ' + APP_VERSION}>v{APP_VERSION}</Link>
        <ExternalLink href="https://columbiacloudworks.com" showIcon={false} className="hidden text-muted-foreground hover:underline lg:inline">
          Columbia Cloudworks LLC
        </ExternalLink>
      </div>
      <nav aria-label="Legal and status" className="flex items-center gap-5">
        <DropdownMenu>
          <DropdownMenuTrigger aria-label="Legal links" className="flex min-h-11 items-center gap-1 hover:text-foreground">
            Legal <ChevronDown size={14} />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end"><LegalItems /></DropdownMenuContent>
        </DropdownMenu>
        <ExternalLink href={statusUrl} showIcon={false} className="flex min-h-11 items-center gap-1.5 text-muted-foreground hover:text-foreground">
          <Activity size={15} /> Status
        </ExternalLink>
      </nav>
    </footer>
  );
}

function Help({ mobile, collapsed, active, close }: {
  mobile: boolean; collapsed: boolean; active: boolean; close?: () => void;
}) {
  const { openBugReport } = useBugReport();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className={cn('device-link flex-1', active && 'bg-accent text-accent-foreground')}
        aria-label="Help" title="Help">
        <CircleHelp size={18} />{!collapsed && 'Help'}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" side="top" className="max-h-[var(--radix-dropdown-menu-content-available-height)] w-60 overflow-y-auto [&_[role=menuitem]]:gap-2 [&_svg]:size-4">
        <DropdownMenuItem asChild>
          <a href={SUPPORT_DOCS_URL} target="_blank" rel="noopener noreferrer"><BookOpen /> Help Center</a>
        </DropdownMenuItem>
        <DropdownMenuItem asChild><Link to="/dashboard/support" onClick={close}><LifeBuoy /> Support &amp; tickets</Link></DropdownMenuItem>
        <DropdownMenuItem onSelect={() => { close?.(); openBugReport(); }}><Bug /> Report an issue</DropdownMenuItem>
        {mobile && <>
          <DropdownMenuItem asChild><a href={statusUrl} target="_blank" rel="noopener noreferrer"><Activity /> Status</a></DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuLabel>Legal · EquipQR® v{APP_VERSION}</DropdownMenuLabel>
          <LegalItems />
        </>}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

interface LinkProps {
  order: NavigationOrder;
  highlight: CSSProperties;
  preview?: boolean;
}
interface MenuProps extends LinkProps {
  mobile?: boolean;
  collapsed?: boolean;
  toggle?: () => void;
  customize?: () => void;
  close?: () => void;
  focusGroup?: Group;
  retryParts?: () => void;
}

export function NavigationLinks({ order, mobile = false, collapsed = false, toggle, customize,
  close, preview, focusGroup, highlight, retryParts }: MenuProps) {
  const { pathname } = useLocation();
  const active = activeDestination(pathname);
  const workspace = mobile ? menuLinks(order) : order.workspace;
  const [expanded, setExpanded] = useState<Partial<Record<Group, boolean>>>({});

  const link = (id: Destination) => {
    const { to, label, icon: Icon } = destinations[id];
    return (
      <Link key={id} to={to} onClick={close} title={label} aria-label={label} className="device-link"
        style={active === id ? highlight : undefined} aria-current={active === id ? 'page' : undefined}>
        <Icon size={18} />{!collapsed && label}
      </Link>
    );
  };

  function group(id: Group) {
    const { label, icon: Icon } = groups[id];
    const containsActive = order[id].some(child => child === active);
    const open = !collapsed && (preview ? focusGroup === id : expanded[id] ?? containsActive);
    return (
      <div key={id} className="scroll-my-2">
        <button type="button" className="device-link" title={label} aria-label={label} aria-expanded={open}
          style={containsActive && !open ? highlight : undefined}
          onClick={event => {
            const section = event.currentTarget.parentElement;
            if (collapsed) toggle?.();
            setExpanded(prev => ({ ...prev, [id]: !open }));
            if (!open && !preview) {
              requestAnimationFrame(() => section?.scrollIntoView?.({ block: 'nearest' }));
            }
          }}>
          <Icon size={18} />
          {!collapsed && <>{label}<ChevronDown className={cn('ml-auto', open && 'rotate-180')} size={15} /></>}
        </button>
        {open && <div className="ml-4 space-y-1 border-l pl-2">{order[id].map(link)}</div>}
      </div>
    );
  }

  return (
    <div className="device-menu" data-collapsed={collapsed}>
      {mobile ? (
        <div className="flex items-center justify-between px-4 pt-2">
          <h2 className="text-xl font-semibold">Menu</h2>
          <button type="button" aria-label="Close menu" onClick={close} className="grid size-11 place-items-center"><X size={20} /></button>
        </div>
      ) : (
        <div className="flex h-16 shrink-0 items-center justify-between border-b px-3">
          {!collapsed && <Link to="/dashboard" className="flex items-center gap-2 pl-1 text-xl font-bold tracking-tight">
            <Logo title="" className="text-[#ffbf19] [&_*]:fill-current" />EquipQR
          </Link>}
          {!preview && <button type="button" onClick={toggle} title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} className="grid size-10 place-items-center rounded-lg text-muted-foreground hover:bg-accent">
            <PanelLeft size={18} />
          </button>}
        </div>
      )}
      <nav className={cn('min-h-0 space-y-1 overflow-y-auto overscroll-contain p-3', mobile && !workspace.length && !order.tools.length && !retryParts ? 'hidden' : 'flex-1')} aria-label={mobile ? 'More destinations' : 'Sidebar'}>
        {preview && <div className="flex items-center gap-2 px-3 py-2 text-sm text-primary"><Eye size={16} /> Live preview</div>}
        {!collapsed && workspace.length > 0 && <h3 className="device-caption">Workspace</h3>}
        {workspace.map(link)}
        {retryParts && <button type="button" title="Retry Parts access" onClick={retryParts} className="device-link">
          <destinations.parts.icon size={18} />{!collapsed && 'Retry Parts access'}
        </button>}
        {order.tools.length > 0 && <>
          {collapsed ? <hr /> : <h3 className="device-caption pt-6">Tools</h3>}
          {order.tools.map(group)}
        </>}
      </nav>
      <div className="shrink-0 space-y-2 border-t p-3">
        {!preview && <button type="button" className="device-link justify-center border" onClick={customize}
          disabled={!customize} title={mobile ? 'Customize navigation' : 'Customize sidebar'}
          aria-label={mobile ? 'Customize navigation' : 'Customize sidebar'}>
          <SlidersHorizontal size={17} />{!collapsed && (mobile ? 'Customize navigation' : 'Customize sidebar')}
        </button>}
        <div className={cn('flex gap-1', collapsed && 'flex-col')}>
          <Link to="/dashboard/settings" onClick={close} title="Settings" aria-label="Settings" className="device-link flex-1"
            aria-current={active === 'settings' ? 'page' : undefined} style={active === 'settings' ? highlight : undefined}>
            <Settings size={18} />{!collapsed && 'Settings'}
          </Link>
          <Help mobile={mobile} collapsed={collapsed} active={active === 'help'} close={close} />
        </div>
      </div>
    </div>
  );
}

export function MobileTabs({ order, preview, close, pending }: Omit<LinkProps, 'highlight'> & { close?: () => void; pending?: boolean }) {
  const active = activeDestination(useLocation().pathname);
  const tabs = bottomTabs(order);
  // Let the wider labels take their space with them when a user moves them.
  const gridTemplateColumns = tabs.map(id => id === 'work' || id === 'equipment' ? 'minmax(0, 1.3fr)' : 'minmax(0, 1fr)').join(' ');
  return (
    <nav aria-label="Bottom navigation" className="device-tabs" style={{ gridTemplateColumns }}>
      {tabs.map(id => {
        if (pending && (id === 'teams' || id === 'parts')) return <span key={id} role="status" aria-label="Checking Parts access" />;
        const { to, icon: Icon, label } = destinations[id];
        const selected = active === id;
        return (
          <Link key={id} to={to} onClick={close} aria-current={selected ? 'page' : undefined}
            tabIndex={preview ? -1 : undefined} className="min-w-0" data-scan={id === 'scan'}>
            <span><Icon size={id === 'scan' ? 24 : 21} /></span>
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
