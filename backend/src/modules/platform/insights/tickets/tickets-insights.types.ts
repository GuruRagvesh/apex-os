/**
 * Response shape of GET /api/insights/tickets.
 *
 * Rules every field follows:
 *  - A number that cannot be worked out is null, never 0.
 *  - No percentages, scores, ratings or rankings of people. "N for N" is two numbers.
 *  - The overdue list is a list of tickets (most overdue first), not of people.
 */
import type { DepartmentRef } from '../attendance/attendance-insights.types';

export interface OverdueTicket {
  id: string;
  /** The ticket's own code, e.g. "TCK-0042". */
  code: string;
  title: string;
  owner: { id: string; name: string } | null;
  /** The ticket's department. */
  department: DepartmentRef;
  dueAt: string;
  overdueMinutes: number;
}

export interface StepCounts {
  notStarted: number;
  inProgress: number;
  waitingForReview: number;
  sentBack: number;
  blocked: number;
}

export interface DepartmentLoad extends DepartmentRef {
  /** Open tickets owned by people of this department. */
  open: number;
  /** People counted in this department. */
  people: number;
}

export interface PlanRow {
  /** Null for tickets with no kind of work set. */
  taskTypeId: string | null;
  name: string | null;
  /** Finished tickets of this kind that have a plan and measured time. */
  tickets: number;
  plannedMinutes: number;
  realMinutes: number;
}

export interface TicketsData {
  /** The day the page is about ('yyyy-MM-dd', company time). */
  date: string;
  today: string;
  /** False for an earlier day: what is open right now cannot be worked out for that day. */
  isToday: boolean;
  week: { from: string; to: string };
  numbers: {
    open: number | null;
    dueToday: number | null;
    overdue: number | null;
    finishedThisWeek: number;
    waitingForReview: number | null;
    sentBackThisWeek: number;
  };
  /** New and finished tickets per day, the 14 days ending on `date`. */
  flow: Array<{ date: string; created: number; finished: number }>;
  /** Open tickets by step; null for an earlier day. */
  steps: StepCounts | null;
  /** Null for an earlier day. */
  overdue: OverdueTicket[] | null;
  /** Null for an earlier day. A to Z by department name. */
  departments: DepartmentLoad[] | null;
  /** Open tickets nobody owns yet; null for an earlier day or a team view (teams count owned tickets only). */
  unassignedOpen: number | null;
  plan: {
    from: string;
    to: string;
    rows: PlanRow[];
    /** Finished tickets in the window with no planned time. */
    withoutPlan: number;
    /** Finished tickets with a plan whose time cannot be measured (no worker time recorded, or a timer still running). */
    unmeasured: number;
  };
  /** Times work was sent back, per reporting week, the 8 weeks ending with this week. */
  sentBackByWeek: Array<{ from: string; to: string; count: number }>;
}
