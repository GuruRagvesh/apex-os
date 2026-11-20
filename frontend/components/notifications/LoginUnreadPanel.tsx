'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { notificationsApi } from '@/lib/api';
import { formatRelativeTime } from '@apex/shared-utilities';
import { useAuthStore } from '@apex/core-identity';

const SHOWN_KEY = 'apex-login-unread-shown';

/** Where a notification leads (same rules as the bell). */
const hrefOf = (n: any): string | null =>
  n.entityType === 'TICKET' && n.entityId ? `/tickets/${n.entityId}`
    : n.entityType === 'PROJECT' && n.entityId ? `/projects/${n.entityId}`
      : n.entityType === 'LEAVE' ? '/leave'
        : n.link || null;

/** Identifies this sign-in without keeping the token itself. */
const sessionMark = () => {
  try {
    const token = localStorage.getItem('apex_token') ?? '';
    return token ? `${token.length}:${token.slice(-24)}` : '';
  } catch {
    return '';
  }
};

const readShown = () => {
  try { return localStorage.getItem(SHOWN_KEY) ?? ''; } catch { return ''; /* private mode: show it */ }
};
const noSubscription = () => () => {};

/**
 * Right after signing in, every unread notification is listed one below the other so
 * nothing is missed. Shown once per sign-in (a page refresh does not reopen it) and only
 * when something is unread. The bell keeps working as before.
 */
export function LoginUnreadPanel() {
  const router = useRouter();
  const qc = useQueryClient();
  const { user } = useAuthStore();
  // Storage is read only in the browser (the server render has none), so the first render matches.
  const inBrowser = useSyncExternalStore(noSubscription, () => true, () => false);
  const [closedMark, setClosedMark] = useState('');
  const mark = inBrowser && user?.id ? sessionMark() : '';
  // Once per sign-in, across every tab: the mark is kept in localStorage.
  const open = Boolean(mark) && mark !== closedMark && mark !== readShown();

  const { data, isSuccess } = useQuery({
    queryKey: ['notifications', 'unread-on-login'],
    queryFn: () => notificationsApi.getAll(true) as Promise<any>,
    enabled: open,
    staleTime: 0,
  });
  const unread: any[] = (Array.isArray(data) ? data : (data as any)?.notifications ?? (data as any)?.data?.notifications ?? []).filter((n: any) => !n.isRead);

  const close = () => {
    try { localStorage.setItem(SHOWN_KEY, mark); } catch { /* ignore */ }
    setClosedMark(mark);
  };
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') close(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const refreshCounts = () => Promise.all([
    qc.invalidateQueries({ queryKey: ['notifications-count'] }),
    qc.invalidateQueries({ queryKey: ['notifications'] }),
  ]);
  const openOne = async (n: any) => {
    await notificationsApi.markRead(n.id).catch(() => undefined);
    await refreshCounts();
    const href = hrefOf(n);
    close();
    if (href) router.push(href);
  };
  const markAll = async () => {
    await notificationsApi.markAllRead().catch(() => undefined);
    await refreshCounts();
    close();
  };

  if (!open || !isSuccess || unread.length === 0) return null;
  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-[rgba(15,23,42,0.4)] sm:items-center sm:p-6" onMouseDown={(event) => { if (event.target === event.currentTarget) close(); }}>
      <div role="dialog" aria-modal="true" aria-labelledby="login-unread-title" className="apex-modal flex max-h-[85dvh] w-full max-w-[520px] flex-col overflow-hidden rounded-panel">
        <div className="flex items-center justify-between gap-4 border-b border-[var(--border-subtle)] px-6 py-4">
          <h2 id="login-unread-title" className="text-base font-semibold text-[var(--text-primary)]">Unread notifications <span className="text-[var(--text-secondary)]">({unread.length})</span></h2>
          <button type="button" aria-label="Close" onClick={close} className="apex-btn apex-btn-ghost apex-btn-icon rounded-control"><X size={16} /></button>
        </div>
        <ul className="min-h-0 flex-1 divide-y divide-[var(--border-subtle)] overflow-y-auto">
          {unread.map((n) => (
            <li key={n.id}>
              <button type="button" onClick={() => openOne(n)} className="flex w-full gap-3 px-6 py-3 text-left transition-colors hover:bg-[var(--bg-secondary)]">
                <span aria-hidden="true" className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-[var(--accent)]" />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium text-[var(--text-primary)]">{n.title}</span>
                  {n.message && <span className="mt-0.5 block text-sm text-[var(--text-secondary)]">{n.message}</span>}
                  <span className="mt-1 block text-xs text-[var(--text-tertiary)]">{formatRelativeTime(n.createdAt)}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
        <div className="flex justify-end gap-2 border-t border-[var(--border-subtle)] px-6 py-4">
          <button type="button" onClick={close} className="apex-btn apex-btn-secondary rounded-control">Close</button>
          <button type="button" onClick={markAll} className="apex-btn apex-btn-primary rounded-control">Mark all read</button>
        </div>
      </div>
    </div>
  );
}
