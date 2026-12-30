import { confirmSettingsNavigation } from '@/components/settings/useSettingsDraft';
import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Bell, Settings, HelpCircle, Bug, LogOut, BookOpen, PackagePlus } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { useAuth } from '@/hooks/useAuth';
import { useUser } from '@/contexts/useUser';
import { useIsMobile } from '@/hooks/use-mobile';
import { useBugReport } from '@/features/tickets/context/BugReportContext';
import { useIsDfyOperator } from '@/features/dfy/hooks/useDfyOperator';
import { useOrganization } from '@/contexts/OrganizationContext';
import { useOrganizationNotifications } from '@/hooks/useOrganizationNotifications';
import { useResolvedAvatarUrl } from '@/hooks/useResolvedAvatarUrl';
import NotificationMenuSection from '@/components/notifications/NotificationMenuSection';
import { cn } from '@/lib/utils';
import { SUPPORT_DOCS_URL } from '@/lib/documentationUrl';
import { userDisplayInitials } from '@/utils/userDisplayInitials';

interface UserProfileMenuProps {
  className?: string;
  separateNotifications?: boolean;
}

const UserProfileMenu: React.FC<UserProfileMenuProps> = ({ className, separateNotifications = false }) => {
  const [bellOpen, setBellOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const { signOut } = useAuth();
  const { currentUser } = useUser();
  const { organizationId } = useOrganization();
  const isMobile = useIsMobile();
  const { openBugReport } = useBugReport();
  // Checked only once the menu opens; the server enforces operator access.
  const { data: isDfyOperator = false } = useIsDfyOperator(menuOpen);
  const { notifications, unreadCount, isError, isLoading } = useOrganizationNotifications(organizationId);
  const { data: resolvedAvatarUrl } = useResolvedAvatarUrl(currentUser?.avatar_url);

  const handleSignOut = async () => {
    if (confirmSettingsNavigation()) await signOut();
  };

  const displayName = currentUser?.name?.trim() || 'User';
  const displayEmail = currentUser?.email || '';
  const initials = userDisplayInitials(displayName);
  const avatarLabel = resolvedAvatarUrl ? '' : ` ${initials}`;
  const triggerLabel = `User menu (${displayName})${avatarLabel}` +
    (!separateNotifications && unreadCount > 0 ? ` ${unreadCount} unread notifications` : '');

  return (
    <>
      {separateNotifications && organizationId && (
        <DropdownMenu open={bellOpen} onOpenChange={setBellOpen}>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" className="relative size-11 shrink-0"
              aria-label={'Notifications' + (unreadCount ? ', ' + unreadCount + ' unread' : '')}>
              <Bell className="size-5" aria-hidden />
              {unreadCount > 0 && (
                <Badge variant="destructive" className="absolute right-0 top-0 min-w-4 justify-center px-1 text-[10px]">
                  {unreadCount > 99 ? '99+' : unreadCount}
                </Badge>
              )}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="max-h-[var(--radix-dropdown-menu-content-available-height)] w-80 max-w-[calc(100vw-1rem)] overflow-y-auto">
            <NotificationMenuSection organizationId={organizationId} notifications={notifications}
              isError={isError} isLoading={isLoading} onClose={() => setBellOpen(false)} />
            <DropdownMenuItem asChild>
              <Link to="/dashboard/settings#notifications">Notification settings</Link>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      <DropdownMenu modal={!isMobile} open={menuOpen} onOpenChange={setMenuOpen}>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            className={cn(
              'relative h-8 w-8 rounded-full text-foreground hover:bg-accent hover:text-accent-foreground',
              className,
            )}
            aria-label={triggerLabel}
          >
            <Avatar className="h-7 w-7">
              {resolvedAvatarUrl ? (
                <AvatarImage src={resolvedAvatarUrl} alt={displayName} />
              ) : null}
              <AvatarFallback className="bg-sidebar-primary text-[10px] text-sidebar-primary-foreground">
                {initials}
              </AvatarFallback>
            </Avatar>{' '}
            {!separateNotifications && unreadCount > 0 && (
              <Badge
                variant="destructive"
                className="absolute -top-0.5 -right-0.5 h-3.5 min-w-3.5 flex items-center justify-center p-0 text-[9px] font-medium border border-background"
              >
                {unreadCount > 99 ? '99+' : unreadCount}
              </Badge>
            )}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          className={cn('rounded-lg max-w-[calc(100vw-1rem)] max-h-[var(--radix-dropdown-menu-content-available-height)] overflow-y-auto overscroll-contain', organizationId ? 'w-80' : 'w-56')}
          side="bottom"
          align="end"
          sideOffset={8}
        >
          <DropdownMenuLabel className="flex items-center justify-between gap-2 py-2 pr-1">
            <div className="flex min-w-0 items-center gap-2">
              <Avatar className="h-8 w-8 shrink-0">
                {resolvedAvatarUrl ? (
                  <AvatarImage src={resolvedAvatarUrl} alt={displayName} />
                ) : null}
                <AvatarFallback className="bg-sidebar-primary text-xs text-sidebar-primary-foreground">
                  {initials}
                </AvatarFallback>
              </Avatar>
              <div className="flex min-w-0 flex-col gap-0.5">
                <span className="truncate text-sm font-semibold">{displayName}</span>
                {displayEmail ? (
                  <span className="truncate text-xs font-normal text-muted-foreground">
                    {displayEmail}
                  </span>
                ) : null}
              </div>
            </div>
            {!separateNotifications && <Button
              variant="ghost"
              size="icon"
              asChild
              className="h-8 w-8 shrink-0 text-muted-foreground hover:text-foreground"
              aria-label="Settings"
              title="Settings"
            >
              <Link to="/dashboard/settings" onClick={() => setMenuOpen(false)}>
                <Settings className="h-4 w-4" aria-hidden="true" />
              </Link>
            </Button>}
          </DropdownMenuLabel>
          {organizationId && !separateNotifications ? (
            <NotificationMenuSection
              organizationId={organizationId}
              notifications={notifications}
              isError={isError}
              isLoading={isLoading}
              onClose={() => setMenuOpen(false)}
            />
          ) : (
            <DropdownMenuSeparator />
          )}
          {separateNotifications ? (
            <DropdownMenuItem asChild>
              <Link to="/dashboard/settings"><Settings className="mr-2 size-4" />My account</Link>
            </DropdownMenuItem>
          ) : (
            <>
              <DropdownMenuItem asChild>
                <a
                  href={SUPPORT_DOCS_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-sm cursor-pointer flex items-center"
                >
                  <BookOpen className="mr-2 h-4 w-4" />
                  Help Center
                </a>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link to="/dashboard/support" className="text-sm cursor-pointer">
                  <HelpCircle className="mr-2 h-4 w-4" />
                  Support & tickets
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => {
                  openBugReport();
                }}
                className="text-sm cursor-pointer"
              >
                <Bug className="mr-2 h-4 w-4" />
                Report an Issue
                <span className="ml-auto text-xs text-muted-foreground">Ctrl+Shift+B</span>
              </DropdownMenuItem>
            </>
          )}
          {isDfyOperator && (
            <DropdownMenuItem asChild>
              <Link to="/dashboard/operator/provision" className="text-sm cursor-pointer">
                <PackagePlus className="mr-2 h-4 w-4" />
                Provision a yard
              </Link>
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={handleSignOut} className="text-sm cursor-pointer">
            <LogOut className="mr-2 h-4 w-4" />
            Sign out
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
};

export default UserProfileMenu;
