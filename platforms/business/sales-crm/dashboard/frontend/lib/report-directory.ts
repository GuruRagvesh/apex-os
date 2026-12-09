import type { AnalyticsDirectoryItem, AnalyticsDirectoryPreferences } from "@apex/sales-crm-shared/api";
import { analyticsSectionHref, isAnalyticsSectionPath } from "./dashboard-url";
import { ANALYTICS_SECTION_CATALOGUE, REPORT_CATALOGUE } from "./report-catalogue";

/**
 * The Analytics and Reports directory as the page arranges it (2026-12-08). The server says which items the person may open and holds
 * their own likes, pins and hidden items; this file only joins each item to its description and address and decides the order.
 *
 * Default view: liked and pinned first, then liked only, then pinned only, each alphabetical. Everything else is revealed below them by
 * Load More, a page at a time, also alphabetical. Hidden items appear nowhere except the Hide Reports flow. Search covers every
 * authorised item that is not hidden, whether or not Load More has revealed it.
 */
export interface DirectoryCard extends AnalyticsDirectoryItem {
  summary: string;
  href: string;
  /** "Definition pending" / "Partly available" for a report not fully built yet; empty otherwise. */
  statusNote: string;
  liked: boolean;
  pinned: boolean;
  hidden: boolean;
}

/** How many more items one Load More press reveals. */
export const DIRECTORY_PAGE = 6;

const STATUS_NOTE: Record<string, string> = { ready: "", partial: "Partly available", pending: "Definition pending" };

/** Joins server items to the local catalogue. An item the browser does not know (a newer server) is left out rather than shown broken. */
export function directoryCards(items: readonly AnalyticsDirectoryItem[], preferences: AnalyticsDirectoryPreferences): DirectoryCard[] {
  const liked = new Set(preferences.liked);
  const pinned = new Set(preferences.pinned);
  const hidden = new Set(preferences.hidden);
  const out: DirectoryCard[] = [];
  for (const item of items) {
    const state = { liked: liked.has(item.id), pinned: pinned.has(item.id), hidden: hidden.has(item.id) };
    if (item.kind === "report") {
      const report = REPORT_CATALOGUE.find((entry) => entry.slug === item.key);
      if (!report) continue;
      out.push({ ...item, ...state, summary: report.summary, href: `/sales-crm/analytics/reports/${report.slug}`, statusNote: STATUS_NOTE[report.status] ?? "" });
    } else {
      const page = ANALYTICS_SECTION_CATALOGUE.find((entry) => entry.section === item.key);
      if (!page || !isAnalyticsSectionPath(page.section)) continue;
      out.push({ ...item, ...state, summary: page.summary, href: analyticsSectionHref(page.section), statusNote: "" });
    }
  }
  return out;
}

/** 0 liked and pinned, 1 liked only, 2 pinned only, 3 neither. */
export function priorityRank(card: Pick<DirectoryCard, "liked" | "pinned">): number {
  if (card.liked && card.pinned) return 0;
  if (card.liked) return 1;
  if (card.pinned) return 2;
  return 3;
}

const collator = new Intl.Collator("en", { sensitivity: "base", numeric: true });
/** Alphabetical by name, then by id, so equal names never swap places between renders. */
export const byName = (a: Pick<DirectoryCard, "title" | "id">, b: Pick<DirectoryCard, "title" | "id">) => collator.compare(a.title, b.title) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const byPriority = (a: DirectoryCard, b: DirectoryCard) => priorityRank(a) - priorityRank(b) || byName(a, b);

export interface DirectoryArrangement {
  /** Liked and/or pinned, in priority order, each once. */
  priority: DirectoryCard[];
  /** The neither-liked-nor-pinned items revealed so far, alphabetical. */
  revealed: DirectoryCard[];
  /** How many such items are still behind Load More. */
  remaining: number;
}

export function arrangeDirectory(cards: readonly DirectoryCard[], revealedCount: number): DirectoryArrangement {
  const visible = cards.filter((card) => !card.hidden);
  const priority = visible.filter((card) => priorityRank(card) < 3).sort(byPriority);
  const rest = visible.filter((card) => priorityRank(card) === 3).sort(byName);
  const shown = Math.max(0, Math.min(revealedCount, rest.length));
  return { priority, revealed: rest.slice(0, shown), remaining: rest.length - shown };
}

/** Case-insensitive match on name or description across every non-hidden item; results keep the priority order. */
export function searchDirectory(cards: readonly DirectoryCard[], query: string): DirectoryCard[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  return cards
    .filter((card) => !card.hidden)
    .filter((card) => {
      const text = `${card.title} ${card.summary}`.toLowerCase();
      return words.every((word) => text.includes(word));
    })
    .sort(byPriority);
}

/** The optimistic result of a preference change, applied before the server answers. */
export function applyChange(
  preferences: AnalyticsDirectoryPreferences,
  change: { ids: string[]; liked?: boolean; pinned?: boolean; hidden?: boolean },
): AnalyticsDirectoryPreferences {
  const next = { liked: [...preferences.liked], pinned: [...preferences.pinned], hidden: [...preferences.hidden] };
  for (const key of ["liked", "pinned", "hidden"] as const) {
    const on = change[key];
    if (on === undefined) continue;
    const set = new Set(next[key]);
    for (const id of change.ids) {
      if (on) set.add(id);
      else set.delete(id);
    }
    next[key] = [...set];
  }
  return next;
}

export const kindLabel = (card: Pick<DirectoryCard, "kind">) => (card.kind === "report" ? "Report" : "Analytics");
