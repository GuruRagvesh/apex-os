/**
 * Response shape of GET /api/insights/tickets, mirrored from the backend
 * (backend/src/modules/platform/insights/tickets/tickets-insights.types.ts).
 * The frontend never imports backend files; keep this copy in step by hand.
 */
import type { DepartmentRef } from '../insights-types';

export interface OverdueTicket {
  id: string;
  code: string;
  title: string;
  owner: { id: string; name: string } | null;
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
  open: number;
  people: number;
}

export interface PlanRow {
  taskTypeId: string | null;
  name: string | null;
  tickets: number;
  plannedMinutes: number;
  realMinutes: number;
}

export interface TicketsData {
  date: string;
  today: string;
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
  flow: Array<{ date: string; created: number; finished: number }>;
  steps: StepCounts | null;
  overdue: OverdueTicket[] | null;
  departments: DepartmentLoad[] | null;
  unassignedOpen: number | null;
  plan: { from: string; to: string; rows: PlanRow[]; withoutPlan: number; unmeasured: number };
  sentBackByWeek: Array<{ from: string; to: string; count: number }>;
}
