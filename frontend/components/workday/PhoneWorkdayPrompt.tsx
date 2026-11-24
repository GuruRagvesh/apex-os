'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { formatInTimeZone } from 'date-fns-tz';
import { ArrowRight, Coffee, LogIn, LogOut, Play, X, type LucideIcon } from 'lucide-react';
import { useIsPhone } from '@apex/shared-utilities';
// Same store object as @/store/auth.store, reached through the sanctioned
// identity adapter so this file does not add a legacy auth-store consumer.
import { useAuthStore } from '@apex/core-identity';
import { workdayApi } from '@/lib/api';
import { COMPANY_TIMEZONE, formatCompanyDate } from '@/lib/company-date';
import { EVENING_FALLBACK_COMPANY_TIME, workdayOffer, type PromptState } from './workday-offer';
import { requestWorkdayAction, type WorkdayActionRequest } from './workday-action-request';

/**
 * Phone workday prompt.
 *
 * On a phone, at the moments that matter, the next workday action fills the
 * screen as two large halves. It is a larger doorway to the one workday
 * surface, not a second one: a tap leaves a request for WorkdayBar, which runs
 * the same handler, modal, photo and location capture as its own button.
 *
 * - Phones only (useIsPhone). Desktop renders nothing.
 * - Only the actions WorkdayBar offers right now (workdayOffer).
 * - Once per state per company day per person, remembered in this browser.
 * - Waits behind any other open dialog and never stacks on one.
 * - "Go to Apex" and Close always let the person past it.
 */

const SEEN_PREFIX = 'apex-phone-workday-prompt:v1';
const PROMPT_ATTR = 'data-phone-workday-prompt';

type Half = { action: WorkdayActionRequest | 'dismiss'; label: string; detail: string; icon: LucideIcon };

function seenKey(userId: string, companyDate: string, state: PromptState) {
  return `${SEEN_PREFIX}:${userId}:${companyDate}:${state}`;
}
function wasSeen(key: string) {
  try { return window.localStorage.getItem(key) === '1'; } catch { return false; }
}
function markSeen(key: string) {
  try { window.localStorage.setItem(key, '1'); } catch { /* storage blocked: shows again next open */ }
}

function formatMinutes(minutes: number) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

/**
 * True while any other dialog is open on the page: anything marked as a dialog,
 * plus the portaled workday modals (PunchModal, BreakModal, EndDayModal…),
 * which ModalPortal renders as a `fixed inset-0` layer directly under <body>
 * without a dialog role. globals.css recognises modals by the same selector.
 */
const OTHER_DIALOGS = [
  `[role="dialog"]:not([${PROMPT_ATTR}])`,
  `[aria-modal="true"]:not([${PROMPT_ATTR}])`,
  'body > div.fixed.inset-0',
  'body > section.fixed.inset-0',
].join(', ');
/**
 * Only a dialog that is actually showing counts. On a phone the closed
 * navigation drawer keeps role="dialog" but is aria-hidden and invisible;
 * counting it would hold the prompt back forever.
 */
function isShowing(el: Element) {
  if (el.closest('[aria-hidden="true"]')) return false;
  const style = getComputedStyle(el);
  if (style.visibility === 'hidden' || style.display === 'none') return false;
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}
function otherDialogOpen() {
  return Array.from(document.querySelectorAll(OTHER_DIALOGS)).some(isShowing);
}

export function PhoneWorkdayPrompt() {
  const isPhone = useIsPhone();
  const user = useAuthStore((s) => s.user);
  const router = useRouter();
  const pathname = usePathname();
  // Read on every render. Returning to the foreground refetches the workday
  // (React Query's refetchOnWindowFocus), and that re-render picks up the
  // current time. This component adds no visibility or focus listener of its
  // own: idle-retirement.spec.ts forbids any such handler in the frontend.
  const now = new Date();
  const [blockedByOverlay, setBlockedByOverlay] = useState(true);
  const [dismissedKey, setDismissedKey] = useState<string | null>(null);
  // The key this tab has already shown. Once shown it counts as seen for the
  // day, but stays up until the person leaves it.
  const [shownKey, setShownKey] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);

  // Same query, key and function as WorkdayBar, so they share one cache entry.
  // Returning to the foreground is an "open" too: this refetches then.
  const { data: todayData, dataUpdatedAt } = useQuery({
    queryKey: ['workday-today'],
    queryFn: () => workdayApi.getToday() as Promise<any>,
    enabled: isPhone && Boolean(user?.id),
    staleTime: 0,
    refetchOnWindowFocus: true,
  });

  // Wait our turn: never open while another dialog is up, and step aside if
  // one appears (a meeting invite, an announcement, a break warning…).
  useEffect(() => {
    if (!isPhone) return;
    const check = () => setBlockedByOverlay(otherDialogOpen());
    check();
    const observer = new MutationObserver(check);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['role', 'aria-modal', 'aria-hidden', 'class'] });
    return () => observer.disconnect();
  }, [isPhone]);

  let state = workdayOffer(todayData, now);
  const companyNow = formatInTimeZone(now, COMPANY_TIMEZONE, 'HH:mm');
  const isEvening = companyNow >= EVENING_FALLBACK_COMPANY_TIME;
  // A person who is working and opens Apex before evening goes straight in.
  if (state === 'working' && !isEvening) state = null;

  const companyDate = formatCompanyDate(now);
  const key = user?.id && state ? seenKey(user.id, companyDate, state) : null;
  const open =
    isPhone &&
    !!key &&
    !(user as any)?.mustChangePassword &&
    !blockedByOverlay &&
    dismissedKey !== key &&
    (shownKey === key || !wasSeen(key));

  // Once per state per company day: record it the moment it is shown.
  useEffect(() => {
    if (open && key && shownKey !== key) {
      markSeen(key);
      setShownKey(key);
    }
  }, [open, key, shownKey]);

  const close = useCallback(() => {
    if (key) {
      markSeen(key);
      setDismissedKey(key);
    }
  }, [key]);

  const run = (action: Half['action']) => {
    close();
    if (action === 'dismiss') return;
    requestWorkdayAction(action);
    // WorkdayBar lives on the dashboard; it picks the request up there.
    if (pathname !== '/dashboard') router.push('/dashboard');
  };

  // Dialog focus: move in, stay in, go back out where it came from.
  useEffect(() => {
    if (!open) return;
    returnFocusRef.current = document.activeElement as HTMLElement | null;
    const first = dialogRef.current?.querySelector<HTMLElement>('[data-autofocus]');
    first?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        close();
        return;
      }
      if (e.key !== 'Tab' || !dialogRef.current) return;
      const items = Array.from(dialogRef.current.querySelectorAll<HTMLElement>('button:not([disabled])'));
      if (items.length === 0) return;
      const firstItem = items[0];
      const lastItem = items[items.length - 1];
      if (e.shiftKey && document.activeElement === firstItem) {
        e.preventDefault();
        lastItem.focus();
      } else if (!e.shiftKey && document.activeElement === lastItem) {
        e.preventDefault();
        firstItem.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      returnFocusRef.current?.focus?.();
    };
  }, [open, close]);

  if (!open || !state) return null;

  const timeNow = now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const sinceFetch = dataUpdatedAt ? Math.max(0, Math.floor((now.getTime() - dataUpdatedAt) / 60000)) : 0;
  const worked = ((todayData as any)?.focusedWorkMinutes ?? (todayData as any)?.elapsedWorkMinutes ?? 0) + (state === 'working' ? sinceFetch : 0);
  const openBreak = (todayData as any)?.session?.breakLogs?.find((b: any) => !b.endAt);
  const breakSince = openBreak?.startAt
    ? new Date(openBreak.startAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    : null;

  const [title, top, bottom]: [string, Half, Half] =
    state === 'start'
      ? ['Ready to start your day?',
        { action: 'start', label: 'Start Work', detail: `It is ${timeNow}. A photo and your location are recorded.`, icon: LogIn },
        { action: 'dismiss', label: 'Go to Apex', detail: 'Start later from Home.', icon: ArrowRight }]
      : state === 'working'
        ? ['Still working?',
          { action: 'break', label: 'Break', detail: `You have worked ${formatMinutes(worked)} today.`, icon: Coffee },
          { action: 'endDay', label: 'End Day', detail: `It is ${timeNow}. A photo and your location are recorded.`, icon: LogOut }]
        : ['You are on a break',
          { action: 'resume', label: 'Resume Work', detail: breakSince ? `On break since ${breakSince}.` : 'Back to work.', icon: Play },
          { action: 'dismiss', label: 'Go to Apex', detail: 'Stay on your break.', icon: ArrowRight }];

  // The primary action for each state is the top half, except in the evening,
  // when ending the day is the likelier choice.
  const primary: 'top' | 'bottom' = state === 'working' ? 'bottom' : 'top';

  const renderHalf = (half: Half, isPrimary: boolean, autofocus: boolean) => {
    const Icon = half.icon;
    return (
      <button
        type="button"
        onClick={() => run(half.action)}
        data-autofocus={autofocus ? '' : undefined}
        aria-label={`${half.label}. ${half.detail}`}
        className="flex min-h-[34dvh] flex-1 flex-col items-center justify-center gap-3 rounded-3xl px-6 text-center motion-safe:transition-transform motion-safe:active:scale-[0.98] focus-visible:outline focus-visible:outline-4 focus-visible:outline-offset-2"
        style={{
          background: isPrimary ? 'var(--accent-subtle)' : 'var(--surface-card)',
          border: isPrimary ? '3px solid var(--accent)' : '1px solid var(--border-primary)',
          color: 'var(--text-primary)',
          outlineColor: 'var(--accent-ring)',
        }}
      >
        <span
          aria-hidden="true"
          className="flex h-16 w-16 items-center justify-center rounded-full"
          style={isPrimary
            ? { background: 'var(--accent)', color: 'var(--surface-card)' }
            : { background: 'var(--bg-secondary)', color: 'var(--text-secondary)' }}
        >
          <Icon size={32} />
        </span>
        <span className={`text-[28px] leading-tight ${isPrimary ? 'font-extrabold' : 'font-bold'}`}>{half.label}</span>
        <span className="text-lg" style={{ color: 'var(--text-secondary)' }}>{half.detail}</span>
      </button>
    );
  };

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby="phone-workday-prompt-title"
      {...{ [PROMPT_ATTR]: '' }}
      // Positioned inline, not with the `fixed inset-0` classes: the app-wide
      // modal rule in globals.css turns any `div.fixed.inset-0[role="dialog"]`
      // into a dimmed, see-through backdrop. This is a full screen, not a scrim.
      className="z-[70] flex h-[100dvh] flex-col gap-3"
      style={{
        position: 'fixed',
        inset: 0,
        background: 'var(--bg-primary)',
        paddingTop: 'max(12px, env(safe-area-inset-top))',
        paddingBottom: 'max(12px, env(safe-area-inset-bottom))',
        paddingLeft: 'max(12px, env(safe-area-inset-left))',
        paddingRight: 'max(12px, env(safe-area-inset-right))',
      }}
    >
      <div className="flex items-center justify-between gap-3 px-1">
        <h2 id="phone-workday-prompt-title" className="text-lg font-bold" style={{ color: 'var(--text-primary)' }}>
          {title}
        </h2>
        <button
          type="button"
          onClick={() => run('dismiss')}
          aria-label="Close and go to Apex"
          className="flex h-12 w-12 items-center justify-center rounded-full focus-visible:outline focus-visible:outline-4"
          style={{ color: 'var(--text-secondary)', outlineColor: 'var(--accent-ring)' }}
        >
          <X size={24} aria-hidden="true" />
        </button>
      </div>
      {renderHalf(top, primary === 'top', primary === 'top')}
      {renderHalf(bottom, primary === 'bottom', primary === 'bottom')}
    </div>
  );
}
