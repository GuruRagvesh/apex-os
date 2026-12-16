// Mirror of the server's types: backend/src/modules/platform/work-analytics/productivity/productivity-analytics.types.ts.
/**
 * Work and Productivity -> Productivity: what the three views return
 * (docs/design/work-productivity/wp-productivity.html). Every number is added
 * up on the server; the browser only draws.
 *
 * Minutes are exact (not rounded); the page rounds only for display. A number
 * that cannot be worked out is null and shows as "—", never 0.
 */
import type { Rate } from '../tickets/tickets-types';
import type { KpiState } from '../workday/workday-types';

/** Months are 'YYYY-MM' in the company time zone. */
export type MonthKey = string;

/** The five kinds of recording gap (design tiles, in order). */
export type GapKind = 'noTicketWork' | 'noWorkday' | 'overlappingTimers' | 'outsideWorkday' | 'autoClosed' | 'longTimer';
export const GAP_KINDS: GapKind[] = ['noTicketWork', 'noWorkday', 'overlappingTimers', 'outsideWorkday', 'autoClosed', 'longTimer'];

export interface ProductivityQuery {
  /** First month, 'YYYY-MM'. Default: first month of this financial year. */
  from?: string;
  /** Last month, 'YYYY-MM'. Default: this month. */
  to?: string;
  /** A department id inside the viewer's scope. */
  departmentId?: string;
  /** Part of a person's name. */
  q?: string;
  /** Recording gaps: one kind only. */
  kind?: string;
  /** Recording gaps: page, from 1. Default 1. */
  page?: string | number;
}

export interface ProductivityFilters {
  from: MonthKey;
  to: MonthKey;
  departmentId: string | null;
  q: string | null;
}

export interface ProductivityOptions {
  departments: Array<{ id: string; name: string }>;
  /** First month with a started workday in scope, or null. */
  firstMonth: MonthKey | null;
  currentMonth: MonthKey;
  financialYearStart: MonthKey;
}

export interface ProductivityKpis {
  /** Workday minutes on comparable days, meetings and breaks taken out. days = comparable days; people = people with one. */
  comparableHours: { state: KpiState; minutes: number | null; days: number | null; people: number };
  /** Comparable minutes during which at least one ticket timer ran (timers joined first). */
  matchedHours: { state: KpiState; minutes: number | null };
  /** matched ÷ comparable, minutes added up first. */
  coverage: { state: KpiState; rate: Rate };
  /** comparable − matched; share of comparable. */
  unmatchedHours: { state: KpiState; minutes: number | null; share: Rate };
  /** Comparable days with no ticket timer at all that day; share of comparable days. */
  daysNoTicketWork: { state: KpiState; count: number | null; share: Rate };
  /** From the Tickets service, never counted here: approvals by someone other than the worker, over all approvals. */
  approvedByAnother: { state: KpiState; rate: Rate };
  /** Extra timer minutes from timers running together. */
  timerOverlap: {
    state: KpiState;
    minutes: number | null;
    /** People with more than 5 hours of overlap in the dates. */
    peopleOverFiveHours: number;
    /** The six months ending at filters.to. */
    lastSix: Array<{ month: MonthKey; minutes: number }>;
  };
  /** Workdays left out of coverage (auto-closed, or marked for review); share of every workday recorded. */
  daysLeftOut: { state: KpiState; count: number | null; share: Rate };
}

export interface CoverageMonth {
  month: MonthKey;
  /** The month is not over yet. */
  partial: boolean;
  comparableMinutes: number;
  matchedMinutes: number;
  coverage: Rate;
  daysNoTicketWork: number;
  daysCompared: number;
  daysLeftOut: number;
  overlapMinutes: number;
}

export interface CoverageDepartment {
  department: string;
  people: number;
  comparableMinutes: number;
  matchedMinutes: number;
  coverage: Rate;
}

export interface ProductivityCoverageData {
  view: 'coverage';
  kpis: ProductivityKpis;
  charts: { months: CoverageMonth[]; departments: CoverageDepartment[] };
}

export interface GapRow {
  kind: GapKind;
  userId: string;
  person: string;
  department: string | null;
  isTeamLead: boolean;
  /** Company date, yyyy-MM-dd. */
  day: string;
  /**
   * noTicketWork: the day's comparable minutes; noWorkday: timer minutes that
   * day; overlappingTimers: extra minutes; outsideWorkday: timer minutes
   * outside the workday; autoClosed: null.
   */
  minutes: number | null;
}

export interface ProductivityGapsData {
  view: 'gaps';
  kpis: ProductivityKpis;
  /** Rows of each kind in the dates (all kinds, whatever the kind filter). */
  counts: Record<GapKind, number> & { all: number };
  kind: GapKind | null;
  page: number;
  pageSize: number;
  /** Rows of the kind asked for. */
  total: number;
  /** Newest first, then person A to Z. */
  rows: GapRow[];
}

export interface ProductivityPersonRow {
  userId: string;
  name: string;
  department: string | null;
  isTeamLead: boolean;
  daysCompared: number;
  comparableMinutes: number;
  matchedMinutes: number;
  coverage: Rate;
  unmatchedMinutes: number;
  daysNoTicketWork: number;
  overlapMinutes: number;
  daysLeftOut: number;
  /** Why the person needs a look; empty when they do not. */
  reasons: string[];
}

export interface ProductivityPeopleTotals {
  people: number;
  daysCompared: number;
  comparableMinutes: number;
  matchedMinutes: number;
  coverage: Rate;
  unmatchedMinutes: number;
  daysNoTicketWork: number;
  overlapMinutes: number;
  daysLeftOut: number;
}

export interface ProductivityPeopleData {
  view: 'people';
  kpis: ProductivityKpis;
  /** Everyone, A to Z. */
  rows: ProductivityPersonRow[];
  totals: { everyone: ProductivityPeopleTotals; needsAttention: ProductivityPeopleTotals };
}

export type ProductivityViewData = ProductivityCoverageData | ProductivityGapsData | ProductivityPeopleData;
