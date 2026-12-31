import { toast } from 'sonner';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { LoadError } from '@/components/common/LoadError';
import React, { useState } from 'react';
import { handleKeyboardActivation } from '@/components/a11y/keyboard';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Bell, Check, Calendar, ArrowRight } from 'lucide-react';
import NotificationsToolbar from './notifications/NotificationsToolbar';
import { useFormatTimestamp } from '@/hooks/useFormatTimestamp';
import { useNavigate } from 'react-router-dom';
import { useOrganization } from '@/contexts/OrganizationContext';
import { 
  useRealTimeNotifications, 
  useNotificationSubscription,
  useMarkAllNotificationsAsRead
} from '@/hooks/useNotificationSettings';
import { useMarkNotificationAsRead, type Notification } from '@/features/work-orders/hooks/useWorkOrderData';
import { toNotificationData } from '@/hooks/useOrganizationNotifications';
import { useNotificationMarkReadOnClick } from '@/hooks/useNotificationMarkReadOnClick';
import { logger } from '@/utils/logger';
import {
  getNotificationEmoji,
  getNotificationTypeLabel,
} from '@/utils/notifications/notificationDisplay';
import {
  navigateForNotification,
  resolveNotificationDestination,
} from '@/utils/notifications/notificationDestination';

const Notifications: React.FC = () => {
  useDocumentTitle('Notifications');
  const { organizationId, switchOrganization } = useOrganization();
  const navigate = useNavigate();
  const { formatDate, formatTime } = useFormatTimestamp();
  const [searchTerm, setSearchTerm] = useState('');
  const [filterType, setFilterType] = useState<string>('all');
  const [filterRead, setFilterRead] = useState<string>('all');

  // Set up real-time notifications
  const { data: notificationRows = [], isLoading, isError, refetch } = useRealTimeNotifications(organizationId || '');
  const notifications: Notification[] = notificationRows.map((row) => ({
    ...row,
    data: toNotificationData(row.data),
  }));
  const markAsReadMutation = useMarkNotificationAsRead();
  const markAllAsReadMutation = useMarkAllNotificationsAsRead();
  
  // Set up real-time subscription
  useNotificationSubscription(organizationId || '');

  // Filter notifications based on search and filters
  const filteredNotifications = notifications.filter(notification => {
    const matchesSearch = notification.title.toLowerCase().includes(searchTerm.toLowerCase()) ||
                         notification.message.toLowerCase().includes(searchTerm.toLowerCase());
    
    const matchesType = filterType === 'all' || notification.type === filterType;
    
    const matchesRead = filterRead === 'all' || 
                       (filterRead === 'read' && notification.read) ||
                       (filterRead === 'unread' && !notification.read);
    
    return matchesSearch && matchesType && matchesRead;
  });

  const unreadIds = filteredNotifications.filter(n => !n.read).map(n => n.id);
  const unreadCount = unreadIds.length;

  const markReadIfNeeded = useNotificationMarkReadOnClick(markAsReadMutation);

  const handleNotificationClick = async (notification: Notification) => {
    const navigated = await navigateForNotification({
      notification,
      organizationId: organizationId ?? undefined,
      navigate,
      switchOrganization,
    });
    if (!navigated && resolveNotificationDestination(notification).navigable) {
      toast.error('Could not switch organizations. Try opening this notification again.');
      return;
    }
    await markReadIfNeeded(notification);
  };

  const handleMarkAllAsRead = async () => {
    if (!organizationId) return;
    
    try {
      await markAllAsReadMutation.mutateAsync({ organizationId, ids: unreadIds });
    } catch (error) {
      logger.error('Error marking all notifications as read', error);
    }
  };

  if (isError) {
    return <div className="space-y-4">
      <h1 data-route-heading="true" tabIndex={-1} className="text-2xl font-semibold">Notifications</h1>
      <LoadError label="notifications" retry={refetch} />
    </div>;
  }

  if (isLoading) {
    return (
      <div className="mx-auto max-w-7xl space-y-6 p-3 sm:p-6 lg:p-8">
        <div>
          <h1 data-route-heading="true" tabIndex={-1} className="text-3xl font-bold">Notifications</h1>
          <p className="text-muted-foreground mt-2">
            Your notification history
          </p>
        </div>
        <Card>
          <CardContent className="p-6">
            <div className="h-64 bg-muted animate-pulse rounded" />
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-3 sm:p-6 lg:p-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 data-route-heading="true" tabIndex={-1} className="text-2xl font-bold flex flex-wrap items-center gap-2 sm:text-3xl">
            <Bell className="h-8 w-8" />
            Notifications
            {unreadCount > 0 && (
              <Badge variant="destructive">{unreadCount} unread</Badge>
            )}
          </h1>
          <p className="text-muted-foreground mt-2">
            Unread first. Showing up to 100 organization and 50 account-wide notifications.
          </p>
        </div>
        
        {unreadCount > 0 && (
          <Button disabled={markAllAsReadMutation.isPending} onClick={handleMarkAllAsRead} variant="outline">
            <Check className="h-4 w-4 mr-2" />
            Mark visible as read
          </Button>
        )}
      </div>

      {/* Filters */}
      <NotificationsToolbar
        searchTerm={searchTerm}
        filterType={filterType}
        filterRead={filterRead}
        resultCount={filteredNotifications.length}
        onSearchChange={setSearchTerm}
        onFilterTypeChange={setFilterType}
        onFilterReadChange={setFilterRead}
        onClearFilters={() => {
          setSearchTerm('');
          setFilterType('all');
          setFilterRead('all');
        }}
      />

      {/* Notifications List */}
      <Card>
        <CardHeader>
          <CardTitle className="text-lg flex flex-wrap items-center gap-2">
            <Calendar className="h-5 w-5" />
            Notification History
            <Badge variant="secondary">{filteredNotifications.length} {filteredNotifications.length === 1 ? 'notification' : 'notifications'}</Badge>
          </CardTitle>
        </CardHeader>
        <CardContent>
          {filteredNotifications.length === 0 ? (
            <div className="text-center py-12 text-muted-foreground">
              <Bell className="h-16 w-16 mx-auto mb-4 opacity-30" />
              <p className="text-lg font-medium mb-2">No notifications found</p>
              <p className="text-sm">
                {searchTerm ? 'Try another search.' : filterType !== 'all' || filterRead !== 'all'
                  ? 'Try adjusting your filters.' : "You'll see work order notifications here."}
              </p>
              {searchTerm ? (
                <Button variant="outline" className="mt-3" onClick={() => setSearchTerm('')}>Clear search</Button>
              ) : (filterType !== 'all' || filterRead !== 'all') && (
                <Button variant="outline" className="mt-3" onClick={() => { setFilterType('all'); setFilterRead('all'); }}>Clear filters</Button>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              {filteredNotifications.map((notification) => {
                const dest = resolveNotificationDestination(notification);
                const isTransferRequest =
                  notification.type === 'ownership_transfer_request' ||
                  notification.type === 'workspace_merge_request';
                const isActionRequired = isTransferRequest && !notification.read;
                
                return (
                <div
                  key={notification.id}
                  role="button"
                  tabIndex={0}
                  className={`p-4 rounded-lg border transition-colors cursor-pointer hover:bg-muted/50 ${
                    isActionRequired
                      ? 'bg-primary/5 border-primary/40 border-l-4'
                      : notification.read 
                        ? 'bg-background'
                        : 'bg-muted/30 border-primary/20'
                  }`}
                  onClick={() => handleNotificationClick(notification)}
                  onKeyDown={(e) =>
                    handleKeyboardActivation(e, () => handleNotificationClick(notification))
                  }
                >
                  <div className="flex gap-4">
                    <div className="text-2xl shrink-0 mt-1">
                      {getNotificationEmoji(notification.type)}
                    </div>
                    
                    <div className="flex-1 min-w-0">
                      <div className="flex flex-wrap items-start justify-between gap-2 mb-2">
                        <div className="min-w-0 flex-auto wrap-anywhere">
                          <h3 className="font-medium text-sm sm:text-base flex items-center gap-2">
                            {notification.title}
                            {!notification.read && (
                              <div className="h-2 w-2 bg-primary rounded-full shrink-0" />
                            )}
                          </h3>
                          <Badge variant="outline" className="text-xs mt-1">
                            {getNotificationTypeLabel(notification.type)}
                          </Badge>
                        </div>
                        
                        <div className="text-right shrink-0">
                          <p className="text-xs text-muted-foreground">
                            {formatDate(notification.created_at)}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {formatTime(notification.created_at)}
                          </p>
                        </div>
                      </div>
                      
                      <p className="text-sm text-muted-foreground mb-2 wrap-anywhere">
                        {notification.message}
                      </p>
                      
                      {dest.navigable && (
                        <div className="flex items-center gap-2 mt-3">
                          <ArrowRight className="h-3 w-3 text-primary" />
                          <span className="text-xs text-primary font-medium">
                            {dest.cta.detail}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
};

export default Notifications;
