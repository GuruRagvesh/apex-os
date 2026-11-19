'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Bell, CheckCheck, Loader2 } from 'lucide-react';
import { useQuery, useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { notificationsApi } from '@/lib/api';
import { formatRelativeTime } from '@apex/shared-utilities';
import { pollWhileHealthy } from '@apex/shared-auth';
import { useSalesCrmAccess } from '@apex/sales-crm-shared/api';
import { useAuthStore } from '@apex/core-identity';

/**
 * The Apex notification bell, extracted from the TopBar without changing what it does or how it looks (WP-20 S4).
 * It owns the two notification queries (unread count every 15 s, list every 60 s, both backed off while the backend is
 * unhealthy), mark-one-read, mark-all-read and the panel. The TopBar renders it in the same place. The one socket the
 * TopBar already opens feeds it through `handleApexNotificationNew`; this component never opens a socket of its own.
 */
export function NotificationBell() {
  const router = useRouter();
  const qc = useQueryClient();
  const [showNotifs, setShowNotifs] = useState(false);

  const { data: unreadCount } = useQuery({
    queryKey: ['notifications-count'],
    queryFn: () => notificationsApi.getUnreadCount() as Promise<{ count: number }>,
    refetchInterval: pollWhileHealthy(15000),
  });

  const { data: notifRaw, isLoading: notifsLoading } = useQuery({
    queryKey: ['notifications'],
    queryFn: () => notificationsApi.getAll() as Promise<any>,
    staleTime: 30000,
    refetchInterval: pollWhileHealthy(60000),
  });
  // Backend may return array directly OR { notifications: [...], total }
  const notifications: any[] = Array.isArray(notifRaw)
    ? notifRaw
    : (notifRaw as any)?.notifications ?? (notifRaw as any)?.data?.notifications ?? [];

  const markAllRead = useMutation({
    mutationFn: () => notificationsApi.markAllRead(),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['notifications-count'] });
      qc.invalidateQueries({ queryKey: ['notifications'] });
    },
  });

  const count = (unreadCount as any)?.count ?? 0;

  return (
    <div className="relative">
      <button
        onClick={() => setShowNotifs(!showNotifs)}
        className="relative p-2 rounded-xl transition-colors"
        style={{ color: 'var(--text-secondary)' }}
        onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--bg-tertiary)')}
        onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
      >
        <Bell size={18} />
        {count > 0 && (
          <span className="absolute top-1 right-1 w-4 h-4 bg-red-500 text-white text-[10px] font-bold rounded-full flex items-center justify-center">
            {count > 9 ? '9+' : count}
          </span>
        )}
      </button>

      {showNotifs && (
        <div
          className="absolute right-0 top-10 w-80 max-w-[calc(100vw-1.5rem)] rounded-xl shadow-lg z-50"
          style={{
            backgroundColor: 'var(--surface-elevated)',
            border: '1px solid var(--border-primary)',
          }}
        >
          <div
            className="p-3 flex items-center justify-between"
            style={{ borderBottom: '1px solid var(--border-subtle)' }}
          >
            <h3 className="font-semibold text-sm" style={{ color: 'var(--text-primary)' }}>Notifications</h3>
            <div className="flex items-center gap-2">
              {count > 0 && (
                <button
                  onClick={() => markAllRead.mutate()}
                  disabled={markAllRead.isPending}
                  className="flex items-center gap-1 text-xs disabled:opacity-40 hover:underline"
                  style={{ color: 'var(--accent)' }}
                  title="Mark all as read"
                >
                  <CheckCheck size={13} />
                  Mark all read
                </button>
              )}
              <button
                onClick={() => setShowNotifs(false)}
                className="text-xs hover:opacity-70"
                style={{ color: 'var(--text-tertiary)' }}
              >
                Close
              </button>
            </div>
          </div>
          <div className="max-h-72 overflow-y-auto">
            {notifsLoading ? (
              <div className="flex items-center justify-center py-8">
                <Loader2 size={18} className="animate-spin" style={{ color: 'var(--text-tertiary)' }} />
              </div>
            ) : notifications.length > 0 ? (
              notifications.map((n: any) => {
                const href = n.entityType === 'TICKET' && n.entityId
                  ? `/tickets/${n.entityId}`
                  : n.entityType === 'PROJECT' && n.entityId
                  ? `/projects/${n.entityId}`
                  : n.entityType === 'LEAVE'
                  ? '/leave'
                  : n.link || null;

                const handleClick = () => {
                  if (!n.isRead) {
                    notificationsApi.markRead(n.id).then(() => {
                      qc.invalidateQueries({ queryKey: ['notifications-count'] });
                      qc.invalidateQueries({ queryKey: ['notifications'] });
                    });
                  }
                  if (href) { router.push(href); setShowNotifs(false); }
                };

                return (
                  <div
                    key={n.id}
                    onClick={handleClick}
                    className="flex gap-2.5 transition-colors"
                    style={{
                      padding: '0.75rem',
                      borderBottom: '1px solid var(--border-subtle)',
                      backgroundColor: !n.isRead ? 'var(--accent-subtle)' : 'transparent',
                      cursor: href ? 'pointer' : 'default',
                    }}
                    onMouseEnter={(e) => { if (href) e.currentTarget.style.backgroundColor = 'var(--bg-tertiary)'; }}
                    onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = !n.isRead ? 'var(--accent-subtle)' : 'transparent'; }}
                  >
                    {!n.isRead && (
                      <span className="mt-1.5 flex-shrink-0 w-2 h-2 rounded-full" style={{ backgroundColor: 'var(--accent)' }} />
                    )}
                    <div className={!n.isRead ? 'flex-1' : 'pl-4 flex-1'}>
                      <p className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{n.title}</p>
                      <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>{n.message}</p>
                      <p className="text-xs mt-1" style={{ color: 'var(--text-tertiary)' }}>{formatRelativeTime(n.createdAt)}</p>
                    </div>
                  </div>
                );
              })
            ) : (
              <div className="apex-empty" style={{ padding: '2rem 1rem' }}>
                <div className="apex-empty-icon" style={{ width: '40px', height: '40px', fontSize: '20px' }}>✓</div>
                <p className="apex-empty-title">You&apos;re all caught up</p>
                <p className="apex-empty-desc">No new notifications</p>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * What the TopBar's socket does when a `notification:new` event arrives: bump the count, prepend to the list, toast, and
 * the two side effects for access changes and announcements. Moved here unchanged from the TopBar (WP-20 S4); it is the
 * handler the bell's data depends on, so it lives next to the bell. Sales CRM rows never travel on this event.
 */
export function handleApexNotificationNew(qc: QueryClient, notification: any) {
  qc.setQueryData(['notifications-count'], (old: any) => ({
    count: (old?.count ?? 0) + 1,
  }));
  // Prepend to the open panel list if it's visible
  qc.setQueryData(['notifications'], (old: any) =>
    Array.isArray(old) ? [{ ...notification, isRead: false }, ...old] : old,
  );
  toast(notification.title ?? 'New notification', {
    icon: '🔔',
    duration: 4000,
    style: { fontSize: '13px' },
  });
  if (notification.entityType === 'SalesCrmAccess') {
    // Access changed: re-read the backend entitlement so the workspace
    // menu matches it right away.
    void useSalesCrmAccess.getState().refresh(useAuthStore.getState().user?.id);
  }
  if (notification.entityType === 'announcement') {
    // Reuse the one existing app socket instead of polling a second live
    // channel. The lightweight feed opens the full-screen notice, while
    // the dashboard ticker refreshes from the same event.
    void qc.invalidateQueries({ queryKey: ['current-announcements'] });
    void qc.invalidateQueries({ queryKey: ['home-carousel'] });
  }
}
