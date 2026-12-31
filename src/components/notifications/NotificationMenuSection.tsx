import { toast } from 'sonner';
import { confirmSettingsNavigation } from '@/components/settings/useSettingsDraft';
import React from 'react';
import { Bell, Check, Eye } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu';
import { Link, useNavigate } from 'react-router-dom';
import { useFormatTimestamp } from '@/hooks/useFormatTimestamp';
import { useNotificationMarkReadOnClick } from '@/hooks/useNotificationMarkReadOnClick';
import { logger } from '@/utils/logger';
import { useMarkAllNotificationsAsRead } from '@/hooks/useNotificationSettings';
import { useMarkNotificationAsRead, type Notification } from '@/features/work-orders/hooks/useWorkOrderData';
import { useOrganization } from '@/contexts/OrganizationContext';
import { getNotificationEmoji } from '@/utils/notifications/notificationDisplay';
import {
  navigateForNotification,
  resolveNotificationDestination,
} from '@/utils/notifications/notificationDestination';

interface NotificationMenuSectionProps {
  organizationId: string;
  notifications: Notification[];
  isError: boolean;
  isLoading: boolean;
  onClose: () => void;
}

const NotificationMenuSection: React.FC<NotificationMenuSectionProps> = ({
  organizationId,
  notifications,
  isLoading,
  isError,
  onClose,
}) => {
  const navigate = useNavigate();
  const { formatRelative } = useFormatTimestamp();
  const { switchOrganization } = useOrganization();

  const markAsReadMutation = useMarkNotificationAsRead();
  const markAllAsReadMutation = useMarkAllNotificationsAsRead();

  const recentNotifications = notifications.slice(0, 5);
  const unreadIds = recentNotifications.filter(n => !n.read).map(n => n.id);

  const markReadIfNeeded = useNotificationMarkReadOnClick(markAsReadMutation);

  const handleNotificationClick = async (notification: Notification) => {
    if (resolveNotificationDestination(notification).navigable && !confirmSettingsNavigation()) return;
    const navigated = await navigateForNotification({
      notification,
      organizationId,
      navigate,
      switchOrganization,
    });
    if (!navigated && resolveNotificationDestination(notification).navigable) {
      toast.error('Could not switch organizations. Try opening this notification again.');
      return;
    }
    onClose();
    await markReadIfNeeded(notification);
  };

  const handleMarkAllAsRead = async () => {
    try {
      await markAllAsReadMutation.mutateAsync({ organizationId, ids: unreadIds });
    } catch (error) {
      logger.error('Error marking all notifications as read', error);
    }
  };

  return (
    <>
      <DropdownMenuLabel className="flex items-center justify-between px-2 py-1.5">
        <span className="text-sm font-medium">Notifications</span>
        {unreadIds.length > 0 && (
          <Button
            variant="ghost"
            size="sm"
            onClick={handleMarkAllAsRead}
            className="h-6 text-xs"
          >
            <Check className="h-3 w-3 mr-1" />
            Mark visible as read
          </Button>
        )}
      </DropdownMenuLabel>

      {isLoading ? (
        <p role="status" className="p-3 text-center text-sm">Loading notifications…</p>
      ) : isError ? (
        <p role="alert" className="p-3 text-center text-sm">Could not load notifications. Open all notifications to retry.</p>
      ) : recentNotifications.length === 0 ? (
        <div className="px-4 py-3 text-center text-muted-foreground">
          <Bell className="h-6 w-6 mx-auto mb-1.5 opacity-50" />
          <p className="text-sm">No notifications yet</p>
        </div>
      ) : (
        <div className="max-h-64 overflow-y-auto overscroll-contain">
          <div className="space-y-0.5 px-1">
            {recentNotifications.map((notification) => {
              const dest = resolveNotificationDestination(notification);
              const isTransferRequest =
                notification.type === 'ownership_transfer_request' ||
                notification.type === 'workspace_merge_request';

              return (
                <DropdownMenuItem
                  key={notification.id}
                  className={`p-2.5 cursor-pointer ${isTransferRequest && !notification.read ? 'bg-primary/5 border-l-2 border-primary' : ''}`}
                  onClick={() => handleNotificationClick(notification)}
                >
                  <div className="flex min-w-0 gap-2.5 w-full">
                    <div className="text-base shrink-0">
                      {getNotificationEmoji(notification.type)}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-start justify-between gap-2">
                        <p className={`line-clamp-2 wrap-anywhere text-sm ${notification.read ? 'font-normal' : 'font-semibold'}`}>{notification.title}</p>
                        {!notification.read && (
                          <div className="h-2 w-2 bg-primary rounded-full shrink-0 mt-1.5" />
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground mt-0.5 line-clamp-2 wrap-anywhere">
                        {notification.message}
                      </p>
                      <div className="flex flex-wrap items-center justify-between gap-x-2 mt-0.5">
                        <p className="text-xs text-muted-foreground">
                          {formatRelative(notification.created_at)}
                        </p>
                        {dest.navigable && (
                          <span className="text-xs text-primary font-medium">
                            {dest.cta.compact}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </DropdownMenuItem>
              );
            })}
          </div>
        </div>
      )}

      <DropdownMenuSeparator />
      <DropdownMenuItem asChild className="justify-center">
        <Link to="/dashboard/notifications" onClick={onClose}>
          <Eye className="h-4 w-4 mr-2" />
          View All Notifications
        </Link>
      </DropdownMenuItem>

      <DropdownMenuSeparator />
    </>
  );
};

export default NotificationMenuSection;
