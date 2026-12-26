import { Bug } from 'lucide-react';
import { useBugReport } from '@/features/tickets/context/BugReportContext';

import React from 'react';
import Logo from '@/components/ui/Logo';
import { SidebarTrigger } from '@/components/ui/sidebar';
import { useSidebar } from '@/components/ui/sidebar-context';
import { Separator } from '@/components/ui/separator';
import { Button } from '@/components/ui/button';
import ContextBreadcrumb from './ContextBreadcrumb';
import UserProfileMenu from './UserProfileMenu';
import { ShopSearch } from '@/features/shop-search/ShopSearch';

const TopBar: React.FC = () => {
  const { toggleSidebar } = useSidebar();
  const { openBugReport } = useBugReport();

  return (
    <header
      className="flex min-h-14 sm:min-h-0 sm:h-16 shrink-0 items-center gap-2 transition-none group-has-data-[collapsible=icon]/sidebar-wrapper:h-12 border-b sm:border-b-0"
    >
      <div className="flex items-center gap-2 px-3 sm:px-4 w-full text-foreground">
        {/* Mobile: brand logo doubles as the sidebar trigger. */}
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={toggleSidebar}
          aria-label="Open sidebar"
          className="-ml-1 h-8 w-8 p-1 shrink-0 sm:hidden"
        >
          <Logo size="sm" title="" className="text-primary [&_*]:fill-current" />
        </Button>
        <SidebarTrigger className="-ml-1 shrink-0 hidden sm:inline-flex" />
        <Separator orientation="vertical" className="mr-2 h-4 hidden sm:block border-border" />

        <div className="flex-1 min-w-0 flex items-center justify-center sm:justify-start gap-2">
          <ContextBreadcrumb />
        </div>

        <div className="flex items-center gap-1 sm:gap-2">
          <ShopSearch />
          <Button type="button" variant="ghost" onClick={openBugReport} aria-label="Report an issue" title="Report an issue" className="h-10 w-10 shrink-0 gap-2 px-2 lg:w-auto">
            <Bug className="h-5 w-5" /><span className="hidden lg:inline">Report issue</span>
          </Button>
          <UserProfileMenu />
        </div>
      </div>
    </header>
  );
};

export default TopBar;
