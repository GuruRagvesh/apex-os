'use client';

// The quick access wheel's slots: what can go on it, the default wheel, and
// each person's own wheel (saved in this browser, per user).

import { useCallback, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import {
  AlarmClock, Bell, Bookmark, Briefcase, CalendarCheck, CalendarPlus, Folder, Globe, KanbanSquare,
  Link as LinkIcon, ListTodo, Mail, Star, StickyNote, TicketPlus, Users,
} from 'lucide-react';

export const WHEEL_SLOTS = 8;

/** Icons a slot can have (also the icon picker for your own links). */
export const WHEEL_ICONS: Record<string, ReactNode> = {
  link: <LinkIcon aria-hidden />,
  notes: <StickyNote aria-hidden />,
  todo: <ListTodo aria-hidden />,
  bell: <Bell aria-hidden />,
  alarm: <AlarmClock aria-hidden />,
  ticket: <TicketPlus aria-hidden />,
  leave: <CalendarPlus aria-hidden />,
  attendance: <CalendarCheck aria-hidden />,
  kanban: <KanbanSquare aria-hidden />,
  folder: <Folder aria-hidden />,
  briefcase: <Briefcase aria-hidden />,
  users: <Users aria-hidden />,
  star: <Star aria-hidden />,
  bookmark: <Bookmark aria-hidden />,
  mail: <Mail aria-hidden />,
  globe: <Globe aria-hidden />,
};

export type WheelActionId = 'links' | 'notes' | 'todo' | 'reminders' | 'tickets' | 'apply-leave' | 'new-ticket' | 'leave' | 'kanban' | 'projects' | 'attendance';

export interface WheelAction {
  id: WheelActionId;
  label: string;
  description: string;
  icon: string;
}

/** Everything that can go on the wheel. */
export const WHEEL_ACTIONS: WheelAction[] = [
  { id: 'links', label: 'Daily essentials', description: 'Your quick links', icon: 'link' },
  { id: 'notes', label: 'Notes', description: 'Your personal notes', icon: 'notes' },
  { id: 'todo', label: 'Daily priorities', description: 'Today’s tasks', icon: 'todo' },
  { id: 'reminders', label: 'Reminders', description: 'Remind me at a time', icon: 'bell' },
  { id: 'tickets', label: 'Ticket', description: 'New ticket or a default one', icon: 'ticket' },
  { id: 'apply-leave', label: 'Apply leave', description: 'Request time off', icon: 'leave' },
  { id: 'new-ticket', label: 'New ticket', description: 'The full new ticket form', icon: 'ticket' },
  { id: 'leave', label: 'My leave', description: 'Your leave and balances', icon: 'leave' },
  { id: 'attendance', label: 'My attendance', description: 'Your month at a glance', icon: 'attendance' },
  { id: 'kanban', label: 'Kanban', description: 'Your tickets by stage', icon: 'kanban' },
  { id: 'projects', label: 'Projects', description: 'Your projects', icon: 'folder' },
];

/** The default wheel ("Reset to default"): six actions, then two free slots. */
export const WHEEL_DEFAULT: StoredSlot[] = ['links', 'notes', 'todo', 'reminders', 'tickets', 'apply-leave', null, null];

/** Your own link on the wheel. */
export interface OwnSlot { id: string; label: string; icon: string; href: string }
/** An action id, your own link, or an empty slot. */
export type StoredSlot = WheelActionId | OwnSlot | null;

export const wheelAction = (id: string) => WHEEL_ACTIONS.find((a) => a.id === id);
export const isOwnSlot = (s: StoredSlot): s is OwnSlot => !!s && typeof s === 'object';
/** A link people may save: a page in Apex (/…) or a website (https://…). */
export const isGoodLink = (href: string) => /^\/[^\s]*$/.test(href.trim()) || /^https:\/\/[^\s]+$/.test(href.trim());

const CHANGED = 'apex:quick-wheel-slots';
const keyOf = (userId: string) => `apex.quickwheel.${userId}`;

function readSlots(userId: string): StoredSlot[] {
  try {
    const raw = JSON.parse(window.localStorage.getItem(keyOf(userId)) ?? 'null');
    if (raw && Array.isArray(raw.slots) && raw.slots.length === WHEEL_SLOTS) {
      return raw.slots.map((s: unknown) => {
        if (typeof s === 'string') return wheelAction(s) ? (s as WheelActionId) : null;
        if (s && typeof s === 'object') {
          const o = s as OwnSlot;
          if (typeof o.label === 'string' && typeof o.href === 'string' && isGoodLink(o.href)) {
            return { id: String(o.id ?? `own-${Date.now()}`), label: o.label.slice(0, 22), icon: WHEEL_ICONS[o.icon] ? o.icon : 'link', href: o.href };
          }
        }
        return null;
      });
    }
  } catch { /* storage blocked or a bad value */ }
  return [...WHEEL_DEFAULT];
}

/** Your wheel's 8 slots; every change is shared with an open wheel or Customise at once. */
export function useWheelSlots(userId: string) {
  const [slots, setSlots] = useState<StoredSlot[]>(WHEEL_DEFAULT);
  useEffect(() => {
    const load = () => setSlots(readSlots(userId));
    load();
    const onChanged = (e: Event) => { if ((e as CustomEvent).detail === userId) load(); };
    const onStorage = (e: StorageEvent) => { if (e.key === keyOf(userId)) load(); };
    window.addEventListener(CHANGED, onChanged);
    window.addEventListener('storage', onStorage);
    return () => { window.removeEventListener(CHANGED, onChanged); window.removeEventListener('storage', onStorage); };
  }, [userId]);
  const save = useCallback((next: StoredSlot[]) => {
    setSlots(next);
    try { window.localStorage.setItem(keyOf(userId), JSON.stringify({ v: 1, slots: next.slice(0, WHEEL_SLOTS) })); } catch { /* storage blocked */ }
    window.dispatchEvent(new CustomEvent(CHANGED, { detail: userId }));
  }, [userId]);
  return { slots, save };
}
