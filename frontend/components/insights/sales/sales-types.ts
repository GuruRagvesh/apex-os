/**
 * Response shape of GET /api/insights/sales, mirrored from the backend
 * (backend/src/modules/platform/insights/sales/sales-insights.types.ts).
 * The frontend never imports backend files; keep this copy in step by hand.
 */
import type { DepartmentRef } from '../insights-types';

export interface StepRow {
  step: string;
  leads: number;
}

export interface CallRow {
  followupId: string;
  leadId: string;
  company: string;
  owner: { id: string; name: string };
  time: string | null;
  type: string;
}

export interface SourceRow {
  source: string | null;
  leads: number;
}

export interface WeekRow {
  from: string;
  to: string;
  leads: number;
  isCurrent: boolean;
}

export interface OwnerRow {
  userId: string;
  name: string;
  department: DepartmentRef | null;
  hasLeft: boolean;
  leads: number;
}

export interface SalesData {
  today: string;
  month: { key: string; from: string; to: string };
  departmentView: boolean;
  numbers: {
    newLeadsThisMonth: number;
    followupsDueToday: number;
    followupsMissed: null;
    dealsOpen: null;
    dealsWonThisMonth: null;
    wonValueThisMonth: null;
  };
  notAvailable: { followupsMissed: string; deals: string };
  totalLeads: number;
  leftOutFollowups: number;
  steps: StepRow[];
  otherStageTexts: number;
  callsToday: CallRow[];
  sources: SourceRow[];
  weeks: WeekRow[];
  deals: null;
  owners: OwnerRow[];
  notes: { department: string | null; leftOutDates: string; otherStep: string };
}
