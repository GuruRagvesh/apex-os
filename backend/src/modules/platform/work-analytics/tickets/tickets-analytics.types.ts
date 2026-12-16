/**
 * Work and Productivity -> Tickets: what the four views return
 * (docs/design/work-productivity/wp-tickets.html). Every number is added up
 * on the server from work-analytics.definitions.ts; the browser only draws.
 *
 * Missing is never 0: a number that cannot be worked out is null, and the
 * page shows "—".
 *
 * The frontend keeps a copy of these types in
 * frontend/components/work-analytics/tickets/tickets-types.ts. Change both.
 */
import type { Rate } from '../work-analytics.definitions';

/** Months are 'YYYY-MM' in the company time zone. */
export type MonthKey = string;

export interface TicketsQuery {
  /** First month, 'YYYY-MM'. Default: first month of this financial year (or the first month with tickets). */
  from?: string;
  /** Last month, 'YYYY-MM'. Default: this month. */
  to?: string;
  /** A department id inside the viewer's scope. */
  departmentId?: string;
  /** A work type name, exactly as listed in options.workTypes. */
  workType?: string;
  /** One person (user id). Only narrows: someone outside the viewer's scope gives an empty page. */
  personId?: string;
  /** Part of a person's name or a ticket number. */
  q?: string;
  /** people view only: 'csv' returns the table as CSV. */
  format?: string;
}

export interface TicketsFilters {
  from: MonthKey;
  to: MonthKey;
  departmentId: string | null;
  workType: string | null;
  q: string | null;
  personId: string | null;
}

export interface TicketsOptions {
  /** Departments the viewer may pick (only those with people in scope), A to Z. */
  departments: Array<{ id: string; name: string }>;
  /** Work type names on counted tickets in scope, A to Z. */
  workTypes: string[];
  /** First month with a counted ticket, or null when there are none. */
  firstMonth: MonthKey | null;
  /** This month in the company time zone. */
  currentMonth: MonthKey;
  /** First month of the current financial year. */
  financialYearStart: MonthKey;
}

/** Status labels as the app shows them (Kanban lanes). */
export type OpenStatus = 'OPEN' | 'IN_PROGRESS' | 'REVIEW';

export interface TicketsKpis {
  hoursTracked: {
    /** null when nobody tracked time and no ticket was raised in the dates. */
    hours: number | null;
    perPersonMonth: number | null;
    people: number;
    /** The six months ending at filters.to. */
    lastSix: Array<{ month: MonthKey; hours: number }>;
  };
  finished: {
    /** null when no counted ticket was raised or finished in the dates. */
    finished: number | null;
    started: number;
  };
  openNow: { total: number; byStatus: Record<OpenStatus, number> };
  waitingForReview: { total: number; overTwoDays: number; oldestDays: number | null };
  overdueNow: { total: number; people: number };
  selfApproved: Rate;
  longTimers: {
    count: number;
    people: number;
    hours: number;
    lastSix: Array<{ month: MonthKey; count: number }>;
  };
  /** Share of tickets raised in the dates with the global work type "General". */
  general: Rate;
}

export interface TicketsAnalyticsCharts {
  hoursByMonth: Array<{ month: MonthKey; hours: number; partial: boolean }>;
  startedFinishedByMonth: Array<{ month: MonthKey; started: number; finished: number; partial: boolean }>;
  /** Departments with fewer than MIN_GROUP_SIZE people in scope are grouped as "Other departments". */
  hoursByDepartment: Array<{ department: string; hours: number; people: number; perPersonMonth: number | null }>;
  hoursByWorkType: Array<{ workType: string; hours: number; share: number; isGeneral: boolean }>;
  /** Age since the ticket was raised: under 2 days, 2-7, 8-30, over 30. */
  openByStatusAge: Array<{ status: OpenStatus; buckets: [number, number, number, number] }>;
  waitingByReviewer: Array<{ reviewer: string; upToTwoDays: number; overTwoDays: number; includesOwnWork: boolean }>;
  approvalsByMonth: Array<{ month: MonthKey; byAnother: number; selfApproved: number; partial: boolean }>;
  /** Average elapsed days from sent for review to approval by another person; null when none. */
  timeToReview: Array<{ month: MonthKey; days: number | null; partial: boolean }>;
}

export interface TicketRef {
  id: string;
  /** The ticket number people see, e.g. TK-1040. */
  number: string;
  title: string;
  workType: string | null;
}

export type AttentionKind = 'overdue' | 'review' | 'longTimer' | 'noTicketWork';

export interface AttentionRow {
  kind: AttentionKind;
  ticket: TicketRef | null;
  /** For 'review' the reviewer (null when nobody has picked it up); otherwise the assignee. */
  person: string | null;
  department: string | null;
  /** overdue */
  dueAt?: string | null;
  daysLate?: number;
  status?: OpenStatus;
  /** review */
  doneBy?: string | null;
  waitingDays?: number;
  /** longTimer */
  timerHours?: number;
  timerStartedAt?: string;
  running?: boolean;
}

export interface PersonRow {
  userId: string;
  name: string;
  department: string | null;
  isTeamLead: boolean;
  hours: number | null;
  finished: number;
  openNow: number;
  waitingForReview: number;
  overdue: number;
  longTimers: number;
  selfApproved: number;
  /** Percent of tickets raised in the dates marked General; null when none raised. */
  generalShare: number | null;
  /** Why the person is on the Needs attention list; empty when not. */
  reasons: string[];
}

export interface ReviewRow {
  ticket: TicketRef;
  doneBy: string | null;
  reviewer: string | null;
  samePerson: boolean;
  department: string | null;
  sentAt: string;
  waitingDays: number;
  hoursTracked: number | null;
}

export interface TicketsAnalyticsData {
  view: 'analytics';
  kpis: TicketsKpis;
  charts: TicketsAnalyticsCharts;
}
export interface TicketsAttentionData {
  view: 'attention';
  kpis: TicketsKpis;
  rows: AttentionRow[];
}
/**
 * What the cards count that no person row holds: tickets nobody owns yet (the
 * company view counts them so Open now matches the Kanban board) and, with a
 * ticket-number search, work by people the search did not name. Rows + this = the cards.
 */
export interface NotListedTotals {
  hours: number | null;
  finished: number;
  openNow: number;
  waitingForReview: number;
  overdue: number;
}
export interface TicketsPeopleData {
  view: 'people';
  kpis: TicketsKpis;
  rows: PersonRow[];
  notListed: NotListedTotals;
}
export interface TicketsReviewsData {
  view: 'reviews';
  kpis: TicketsKpis;
  tiles: { waiting: number; overTwoDays: number; oldestDays: number | null; avgDaysToReview: number | null };
  rows: ReviewRow[];
}

export type TicketsViewData = TicketsAnalyticsData | TicketsAttentionData | TicketsPeopleData | TicketsReviewsData;
