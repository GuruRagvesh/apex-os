'use client';

import { useEffect, useSyncExternalStore } from 'react';
import { useQuery } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { Bell } from 'lucide-react';
import { notificationsApi } from '@/lib/api';
import { pollWhileHealthy } from '@apex/shared-auth';
import { useAuthStore } from '@apex/core-identity';

const SHOWN_KEY = 'apex-login-unread-shown';
/** How long the note stays before it fades by itself (owner: 3–5 s). */
const NOTE_MS = 4000;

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
  try { return localStorage.getItem(SHOWN_KEY) ?? ''; } catch { return ''; }
};
const noSubscription = () => () => {};

/**
 * After signing in: a small note "You have N unread notifications" that fades by itself
 * after a few seconds — nothing to close, nothing blocking Start Work (owner, 2026-11-29).
 * It replaced the pop-up that listed every unread notification on each sign-in; the full
 * list stays in the bell. Shown once per sign-in (a refresh does not repeat it) and only
 * when something is unread. It reads the bell's own count, so it adds no server call.
 */
export function LoginUnreadNote() {
  const { user } = useAuthStore();
  const inBrowser = useSyncExternalStore(noSubscription, () => true, () => false);
  const mark = inBrowser && user?.id ? sessionMark() : '';
  const due = Boolean(mark) && mark !== readShown();

  const { data } = useQuery({
    queryKey: ['notifications-count'],
    queryFn: () => notificationsApi.getUnreadCount() as Promise<{ count: number }>,
    refetchInterval: pollWhileHealthy(15000),
    enabled: due,
  });
  const count = typeof data?.count === 'number' ? data.count : null;

  useEffect(() => {
    if (!due || count === null) return;
    try { localStorage.setItem(SHOWN_KEY, mark); } catch { /* private mode: it may show again */ }
    if (count <= 0) return;
    toast(`You have ${count} unread notification${count === 1 ? '' : 's'}`, {
      id: 'login-unread-note',
      icon: <span className="grid h-7 w-7 place-items-center rounded-full" style={{ background: 'var(--apex-note-soft, #F0F7FF)', color: 'var(--apex-note-accent, #18468B)' }}><Bell size={15} aria-hidden="true" /></span>,
      duration: NOTE_MS,
      position: 'top-right',
      // Below the top bar, so it never covers the bell (owner, 2026-11-29). White with a blue bar
      // on the left (owner's final pick, 2026-11-30, canvas page 20 board 6, option B).
      style: {
        marginTop: 56,
        background: 'var(--nm-box, #FFFFFF)',
        // Theme colours (owner, 17 Dec 2026): green in the Green theme, blue in Blue (globals.css --apex-note-*).
        color: 'var(--apex-note-ink, #0A1B42)',
        border: '1.5px solid var(--apex-note-border, #C9D6EA)',
        borderLeft: '5px solid var(--apex-note-accent, #18468B)',
        borderRadius: '14px',
        padding: '10px 14px',
        fontSize: '14px',
        fontWeight: 600,
        boxShadow: '0 10px 24px rgba(0,11,43,0.14)',
      },
    });
  }, [due, count, mark]);

  return null;
}
