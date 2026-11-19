/**
 * Response shape of GET /api/insights/sales.
 *
 * Rules every field follows:
 *  - A number that cannot be worked out is null, never 0, with a reason.
 *  - Only stored leads and follow-ups are read; never sample data.
 *  - Person lists are A to Z by name. No ranking of people.
 */
import type { DepartmentRef } from '../attendance/attendance-insights.types';

export interface StepRow {
  /** A step of the Sales step list, or "Other". */
  step: string;
  leads: number;
}

export interface CallRow {
  followupId: string;
  leadId: string;
  company: string;
  owner: { id: string; name: string };
  /** 'HH:mm', or null when no clear time is set. */
  time: string | null;
  type: string;
}

export interface SourceRow {
  /** The source as typed; null = not set. */
  source: string | null;
  leads: number;
}

export interface WeekRow {
  /** Monday, 'yyyy-MM-dd'. */
  from: string;
  /** Sunday, 'yyyy-MM-dd'. */
  to: string;
  leads: number;
  /** This week, still going. */
  isCurrent: boolean;
}

export interface OwnerRow {
  userId: string;
  name: string;
  department: DepartmentRef | null;
  /** Sign-in off or last working day passed. */
  hasLeft: boolean;
  leads: number;
}

export interface SalesData {
  today: string;
  month: { key: string; from: string; to: string };
  /** True when an admin's top-bar department narrows the page. */
  departmentView: boolean;
  numbers: {
    newLeadsThisMonth: number;
    followupsDueToday: number;
    followupsMissed: null;
    dealsOpen: null;
    dealsWonThisMonth: null;
    wonValueThisMonth: null;
  };
  /** Why the null numbers and visuals are not shown. */
  notAvailable: { followupsMissed: string; deals: string };
  /** Every lead in view, whatever its step. */
  totalLeads: number;
  /** Waiting follow-ups in view whose date is not a plain 'yyyy-MM-dd' date: left out of today's calls. */
  leftOutFollowups: number;
  /** Leads per step, in step order; "Other" last and only when it has leads. */
  steps: StepRow[];
  /** How many different stored stage texts were grouped under "Other". */
  otherStageTexts: number;
  /** Follow-ups set for today, by time (no time last), then company A to Z. */
  callsToday: CallRow[];
  /** New leads this month by source, most first. */
  sources: SourceRow[];
  /** New leads per reporting week, the last 8 weeks, oldest first. */
  weeks: WeekRow[];
  /** Deals are not available yet: always null. */
  deals: null;
  /** Leads per person who looks after them, A to Z. */
  owners: OwnerRow[];
  notes: { department: string | null; leftOutDates: string; otherStep: string };
}
