'use client';

import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { usersApi } from '@apex/core-users/api';
import { clearAppearancePreference, readAppearancePreference, writeAppearancePreference, type AppearanceKey } from '@apex/shared-utilities/appearance-preferences';
import type { SmokeAppearance } from './smoke-renderer';

/**
 * The person's widget choices, kept in the existing per-user appearance
 * preferences of this browser. The smoke appearance is also saved with their
 * account (PATCH /users/me/preferences), so it follows them to other devices.
 */
export const WIDGET_APPEARANCES: Array<{ id: SmokeAppearance; name: string }> = [
  { id: 'mist', name: 'Mist' },
  { id: 'blue-mist', name: 'Blue Mist' },
  { id: 'blue-gold', name: 'Blue & Gold' },
];

const listeners = new Set<() => void>();
const changed = () => listeners.forEach((fn) => fn());
function subscribe(fn: () => void) {
  listeners.add(fn);
  window.addEventListener('storage', fn); // another tab
  return () => { listeners.delete(fn); window.removeEventListener('storage', fn); };
}
function usePreference(userId: string | undefined, key: AppearanceKey) {
  return useSyncExternalStore(subscribe, () => readAppearancePreference(userId, key), () => null);
}

const isAppearance = (value: unknown): value is SmokeAppearance => WIDGET_APPEARANCES.some((a) => a.id === value);

export function useWidgetAppearance(userId: string | undefined): [SmokeAppearance, (next: SmokeAppearance) => void] {
  const client = useQueryClient();
  const local = usePreference(userId, 'widget-appearance');
  const { data: saved } = useQuery({
    queryKey: ['widget-appearance', userId],
    queryFn: async () => ((await usersApi.getPreferences()) as any)?.widgetAppearance ?? null,
    enabled: !!userId,
    staleTime: Infinity,
    retry: false,
  });

  const save = useCallback((next: SmokeAppearance) => {
    // Remembered as unsaved until the server has it, so a choice made offline is sent next time.
    writeAppearancePreference(userId, 'widget-appearance-unsaved', next);
    Promise.resolve(usersApi.updatePreferences({ widgetAppearance: next })).then(() => {
      if (readAppearancePreference(userId, 'widget-appearance-unsaved') === next) clearAppearancePreference(userId, 'widget-appearance-unsaved');
    }).catch(() => { /* kept on this device */ });
  }, [userId]);

  useEffect(() => {
    if (saved === undefined || !userId) return;
    const unsaved = readAppearancePreference(userId, 'widget-appearance-unsaved');
    if (isAppearance(unsaved)) { if (unsaved !== saved) save(unsaved); return; }
    if (isAppearance(saved) && saved !== readAppearancePreference(userId, 'widget-appearance')) {
      writeAppearancePreference(userId, 'widget-appearance', saved);
      changed();
    }
  }, [saved, userId, save]);

  const choose = useCallback((next: SmokeAppearance) => {
    writeAppearancePreference(userId, 'widget-appearance', next);
    changed();
    save(next);
    // A read still on its way must not bring the old choice back.
    void client.cancelQueries({ queryKey: ['widget-appearance', userId] });
    client.setQueryData(['widget-appearance', userId], next);
  }, [client, save, userId]);

  return [isAppearance(local) ? local : 'mist', choose];
}

/** Where the widget sits: distance from the right and bottom edges, so both sizes share one corner. */
export type WidgetLayout = { view: 'expanded' | 'minimized' | 'closed'; right: number; bottom: number; width: number; smoke: number };
export const DEFAULT_LAYOUT: WidgetLayout = { view: 'expanded', right: 24, bottom: 24, width: 300, smoke: 220 };
export const WIDGET_WIDTH = { min: 260, max: 440 };
export const SMOKE_WIDTH = { min: 140, max: 420 };

const within = (value: unknown, min: number, max: number, fallback: number) =>
  (typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback);

export function parseLayout(raw: string | null): WidgetLayout {
  let saved: Partial<WidgetLayout> = {};
  try { saved = JSON.parse(raw ?? '{}') ?? {}; } catch { /* unreadable: use the defaults */ }
  return {
    view: saved.view === 'minimized' || saved.view === 'closed' ? saved.view : 'expanded',
    right: within(saved.right, 0, 1e5, DEFAULT_LAYOUT.right),
    bottom: within(saved.bottom, 0, 1e5, DEFAULT_LAYOUT.bottom),
    width: within(saved.width, WIDGET_WIDTH.min, WIDGET_WIDTH.max, DEFAULT_LAYOUT.width),
    smoke: within(saved.smoke, SMOKE_WIDTH.min, SMOKE_WIDTH.max, DEFAULT_LAYOUT.smoke),
  };
}

export function useWidgetLayout(userId: string | undefined): [WidgetLayout, (change: Partial<WidgetLayout>) => void] {
  const layout = parseLayout(usePreference(userId, 'widget-layout'));
  const update = useCallback((change: Partial<WidgetLayout>) => {
    const current = parseLayout(readAppearancePreference(userId, 'widget-layout'));
    writeAppearancePreference(userId, 'widget-layout', JSON.stringify({ ...current, ...change }));
    changed();
  }, [userId]);
  return [layout, update];
}
