// Which sidebar section an HR Management page was opened from (owner, sidebar v3, 14 Dec 2026).
//
// The People, Attendance and Assets pages serve two sections at one address. The view in the
// URL hash says which: no hash or #analytics is APEX INTELLIGENCE (analytics only); any other
// view (#directory, #daily, #register, ...) is APEX WORKFORCE. Each page's view strip shows only
// that section's views, and the People / Attendance / Assets switch keeps you in the section.
// No address changes: these are the hashes the pages already used (People gains #directory).
import { useSyncExternalStore } from 'react';
import type { HrTab } from './hr-api';

export type HrSection = 'workforce' | 'intelligence';

export const ANALYTICS_VIEW = 'analytics';

/** The view each page opens on in APEX WORKFORCE. */
export const WORKFORCE_VIEW: Record<HrTab, string> = { people: 'directory', attendance: 'daily', assets: 'register' };

/** The section a hash belongs to ('#daily' or 'daily'). */
export function sectionForHash(hash: string): HrSection {
  const view = hash.replace(/^#/, '');
  return view === '' || view === ANALYTICS_VIEW ? 'intelligence' : 'workforce';
}

/** The hash to open a page on, staying in the given section. */
export function viewFor(tab: HrTab, section: HrSection): string {
  return section === 'intelligence' ? ANALYTICS_VIEW : WORKFORCE_VIEW[tab];
}

const subscribe = (callback: () => void) => {
  window.addEventListener('hashchange', callback);
  return () => window.removeEventListener('hashchange', callback);
};
const read = () => window.location.hash;

/** The page's hash ('' on the server), updated on hashchange. */
export function useLocationHash(): string {
  return useSyncExternalStore(subscribe, read, () => '');
}

/**
 * Next.js link navigation changes the hash without a hashchange event. Call this after a link
 * with a hash is followed so every hash reader (the sidebar, the view strips) catches up.
 */
export function announceHashChange() {
  if (typeof window === 'undefined') return;
  const fire = () => window.dispatchEvent(new HashChangeEvent('hashchange'));
  window.setTimeout(fire, 0);
  window.setTimeout(fire, 120);
}
