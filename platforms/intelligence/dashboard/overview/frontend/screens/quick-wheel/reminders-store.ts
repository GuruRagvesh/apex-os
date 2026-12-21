'use client';

// One-time reminders ("Call the vendor at 3:00"), kept in this browser per
// person. When one is due: a desktop notification, or an in-app message when
// those are blocked. It then waits in the Reminders pop-up as "Due" until dismissed.

import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';

export interface TimedReminder {
  id: string;
  text: string;
  /** When it is due (ms). */
  at: number;
  /** When it was shown; it then waits in the list until dismissed. */
  shownAt?: number | null;
}
export const REMINDER_LIMIT = 20;

const CHANGED = 'apex:quick-reminders';
const keyOf = (userId: string) => `apex.reminders.${userId}`;
const newId = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

function read(userId: string): TimedReminder[] {
  try {
    const raw = JSON.parse(window.localStorage.getItem(keyOf(userId)) ?? '[]');
    return Array.isArray(raw) ? raw.filter((r) => r && typeof r.text === 'string' && Number.isFinite(r.at)) : [];
  } catch { return []; }
}
function write(userId: string, items: TimedReminder[]) {
  try { window.localStorage.setItem(keyOf(userId), JSON.stringify(items)); } catch { /* storage blocked or full */ }
  window.dispatchEvent(new CustomEvent(CHANGED, { detail: userId }));
}

/** Your reminders, soonest first; follows changes from other pop-ups and tabs. */
export function useReminders(userId: string | undefined) {
  const [items, setItems] = useState<TimedReminder[]>([]);
  useEffect(() => {
    if (!userId) { setItems([]); return; }
    const load = () => setItems(read(userId));
    load();
    const onChanged = (e: Event) => { if ((e as CustomEvent).detail === userId) load(); };
    const onStorage = (e: StorageEvent) => { if (e.key === keyOf(userId)) load(); };
    window.addEventListener(CHANGED, onChanged);
    window.addEventListener('storage', onStorage);
    return () => { window.removeEventListener(CHANGED, onChanged); window.removeEventListener('storage', onStorage); };
  }, [userId]);
  return items;
}

export function addReminder(userId: string, text: string, at: number): boolean {
  const items = read(userId);
  if (items.length >= REMINDER_LIMIT) return false;
  write(userId, [...items, { id: newId(), text: text.slice(0, 120), at, shownAt: null }].sort((a, b) => a.at - b.at));
  return true;
}
export function removeReminder(userId: string, id: string) {
  write(userId, read(userId).filter((r) => r.id !== id));
}

// ── desktop notifications ───────────────────────────────────────────────────
type Permission = 'unsupported' | 'default' | 'granted' | 'denied';
function permission(): Permission {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  return Notification.permission as Permission;
}
/** Ask once for desktop notifications (call it from a click). */
export async function askReminderPermission() {
  if (permission() !== 'default') return;
  try { await Notification.requestPermission(); } catch { /* the browser said no */ }
}
function notify(r: TimedReminder) {
  if (permission() === 'granted') {
    try {
      // tag: one notification per reminder, even with several Apex tabs open
      const n = new Notification('Reminder', { body: r.text, tag: `apex-reminder-${r.id}`, icon: '/icon-192.png' });
      n.onclick = () => { window.focus(); n.close(); };
      return;
    } catch { /* fall back to the in-app message */ }
  }
  if (document.visibilityState === 'visible') toast(`Reminder: ${r.text}`, { duration: 12_000 });
}

/** Checks every 15 seconds and shows reminders that are due. Mount once (top bar). */
export function useReminderAlerts(userId: string | undefined) {
  useEffect(() => {
    if (!userId) return;
    const check = () => {
      const items = read(userId);
      const now = Date.now();
      const due = items.filter((r) => !r.shownAt && r.at <= now);
      if (!due.length) return;
      due.forEach(notify);
      write(userId, items.map((r) => (due.some((d) => d.id === r.id) ? { ...r, shownAt: now } : r)));
    };
    check();
    const t = window.setInterval(check, 15_000);
    return () => window.clearInterval(t);
  }, [userId]);
}
