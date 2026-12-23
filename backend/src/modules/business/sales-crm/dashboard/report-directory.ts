import { SalesCrmAction } from '../access/sales-crm-access.constants';
import { ANALYTICS_REPORTS } from './analytics-reports';

/**
 * The Analytics and Reports directory (2026-12-08): which reports and analytics pages a person may see there, and their own likes,
 * pins and hidden items. Pure: no database and no clock, so every rule here is unit-tested.
 *
 * Every item today is built in (the 13 reports in `ANALYTICS_REPORTS` and the six analytics pages). Built-in items have no owner, so
 * nobody may edit, delete, share or schedule them: the CRM has no report builder, sharing or scheduling yet. When user-defined
 * reports arrive, their owner checks belong in `itemCapabilities`.
 *
 * A preference is presentation only: it never changes a report's contents or any CRM record.
 */
export type DirectoryItemKind = 'report' | 'analytics';

export interface DirectoryItem {
  /** `report:<slug>` or `analytics:<section>`. */
  id: string;
  kind: DirectoryItemKind;
  key: string;
  title: string;
  builtIn: boolean;
  ownerId: string | null;
  canEdit: boolean;
  canDelete: boolean;
  canShare: boolean;
  canSchedule: boolean;
}

/** The analytics pages and the action that opens each (mirrors the browser's `SECTION_ACTION` for the report tabs). */
export const DIRECTORY_ANALYTICS_PAGES: ReadonlyArray<{ section: string; title: string; action: SalesCrmAction }> = [
  { section: 'overview', title: 'Overview', action: 'dashboard.analytics.view' },
  { section: 'leads-followup', title: 'Leads & Follow-up', action: 'dashboard.analytics.view' },
  { section: 'activity', title: 'Activity', action: 'dashboard.analytics.view' },
  { section: 'requirements-clients', title: 'Requirements & Clients', action: 'dashboard.analytics.view' },
  { section: 'revenue', title: 'Revenue', action: 'dashboard.revenue.view' },
  { section: 'trainers', title: 'Trainers', action: 'trainers.view' },
];

/** The actions the directory itself needs: everyone with Sales CRM access holds them (owner, 23 Dec 2026). */
export const DIRECTORY_ACTIONS: readonly SalesCrmAction[] = ['crm.workspace.open', 'dashboard.reports.view'];

export function canOpenDirectory(actions: readonly string[]): boolean {
  return DIRECTORY_ACTIONS.every((action) => actions.includes(action));
}

/** What a person may do with an item beyond viewing it. Built-in items: nothing (no owner, and no flow exists yet). */
function itemCapabilities(_item: { builtIn: boolean; ownerId: string | null }, _userId: string | undefined) {
  return { canEdit: false, canDelete: false, canShare: false, canSchedule: false };
}

/** Every id the directory knows, authorised or not. Stored preferences are kept only for these. */
export const ALL_DIRECTORY_IDS: ReadonlySet<string> = new Set([
  ...ANALYTICS_REPORTS.map((report) => `report:${report.slug}`),
  ...DIRECTORY_ANALYTICS_PAGES.map((page) => `analytics:${page.section}`),
]);

/**
 * The items this person may see in the directory, reports first then analytics pages (the browser decides the display order). Every
 * report is for everyone; the analytics pages stay with the people who hold `dashboard.analytics.view` (Team Lead and above) as well as
 * the page's own action, the rule the section itself applies.
 */
export function authorisedDirectoryItems(actions: readonly string[], userId?: string): DirectoryItem[] {
  if (!canOpenDirectory(actions)) return [];
  const built = (kind: DirectoryItemKind, key: string, title: string): DirectoryItem => {
    const base = { id: `${kind}:${key}`, kind, key, title, builtIn: true, ownerId: null };
    return { ...base, ...itemCapabilities(base, userId) };
  };
  return [
    ...ANALYTICS_REPORTS.map((report) => built('report', report.slug, report.title)),
    ...DIRECTORY_ANALYTICS_PAGES.filter((page) => actions.includes('dashboard.analytics.view') && actions.includes(page.action)).map((page) => built('analytics', page.section, page.title)),
  ];
}

export interface DirectoryPreferences {
  liked: string[];
  pinned: string[];
  hidden: string[];
}

export const PREFERENCE_KEYS = ['liked', 'pinned', 'hidden'] as const;
export type PreferenceKey = (typeof PREFERENCE_KEYS)[number];

/** The AppSetting key holding one person's directory preferences (the existing per-user preference storage; no migration). */
export const directoryPreferenceKey = (userId: string) => `sales-crm-report-directory-${userId}`;

/** A stored value read safely: only known ids, each once, in stored order. Anything malformed reads as empty. */
export function readPreferences(value: unknown): DirectoryPreferences {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  const list = (raw: unknown) => (Array.isArray(raw) ? [...new Set(raw.filter((id): id is string => typeof id === 'string' && ALL_DIRECTORY_IDS.has(id)))] : []);
  return { liked: list(source.liked), pinned: list(source.pinned), hidden: list(source.hidden) };
}

/** Sets (true) or clears (false) one or more states for the given ids. Ids not named are untouched. */
export function applyPreferenceChange(current: DirectoryPreferences, ids: readonly string[], change: Partial<Record<PreferenceKey, boolean>>): DirectoryPreferences {
  const next: DirectoryPreferences = { liked: [...current.liked], pinned: [...current.pinned], hidden: [...current.hidden] };
  for (const key of PREFERENCE_KEYS) {
    const on = change[key];
    if (on === undefined) continue;
    const set = new Set(next[key]);
    for (const id of ids) {
      if (on) set.add(id);
      else set.delete(id);
    }
    next[key] = [...set];
  }
  return next;
}

/** The preferences as this person sees them now: only items they may currently open (a stored id for a lost page stays stored). */
export function visiblePreferences(preferences: DirectoryPreferences, items: readonly DirectoryItem[]): DirectoryPreferences {
  const allowed = new Set(items.map((item) => item.id));
  const keep = (ids: string[]) => ids.filter((id) => allowed.has(id));
  return { liked: keep(preferences.liked), pinned: keep(preferences.pinned), hidden: keep(preferences.hidden) };
}
