// Response shape of GET /api/insights/company (dashboard 09). Mirrors
// backend/src/modules/platform/insights/company/company-insights.types.ts.
// Departments only: nothing here holds a person's name.
import type { OfCount } from '../insights-types';

export type SourceKey = 'attendance' | 'attendanceMonth' | 'leave' | 'tickets' | 'projects' | 'people' | 'dataHealth';
/** SWITCHED_OFF: that dashboard's own switch is off, so the server did not read it. */
export type SourceState = 'OK' | 'PROCESSING_OFF' | 'FAILED' | 'SWITCHED_OFF';
export type AgeBucket = 'today' | 'oneToThree' | 'fourToSeven' | 'overAWeek';

export interface CompanyDepartmentRow {
  id: string | null;
  name: string | null;
  inToday: number | null;
  expectedToday: number | null;
  onLeave: number | null;
  overdueTickets: number | null;
  missingDetails: number | null;
}

export interface CompanyWeek {
  from: string;
  to: string;
  created: number;
  finished: number;
  soFar: boolean;
}

export interface CompanyData {
  today: string;
  asOf: string | null;
  sources: Record<SourceKey, SourceState>;
  /** Why each source has no numbers; null when it was read. */
  sourceNotes: Record<SourceKey, string | null>;
  numbers: {
    inToday: OfCount;
    onLeaveToday: number | null;
    ticketsOverdue: number | null;
    projectsBehind: number | null;
    joinedThisMonth: number | null;
    leftThisMonth: number | null;
    waitingForDecision: number | null;
  };
  attendanceNote: string | null;
  todayStates: { in: number; inLate: number; leave: number; notIn: number; toCheck: number; expected: number } | null;
  usualDay: OfCount | null;
  departments: CompanyDepartmentRow[] | null;
  waiting: { buckets: Record<AgeBucket, number>; undated: number } | null;
  ticketWeeks: CompanyWeek[] | null;
  projects: { running: number; onTrack: number; behind: number; onHold: number; notStartedYet: number } | null;
  trust: { peopleMissing: number | null; daysToCheck: number | null; daysToCheckNote: string | null } | null;
}
