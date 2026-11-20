/**
 * Response shape of GET /api/insights/company.
 *
 * Rules every field follows:
 *  - A number that cannot be worked out is null, never 0.
 *  - No percentages, scores, ratings or rankings.
 *  - Departments only: no field here holds a person's name or id.
 */
import type { OfCount } from '../attendance/attendance-insights.types';
import type { AgeBucket } from '../data-health/data-health.definitions';
import type { DepartmentRow, SourceKey, SourceState, WeekFlow } from './company.definitions';

export interface CompanyData {
  /** Company today, 'yyyy-MM-dd'. */
  today: string;
  /** The newest time any source worked its numbers out (ISO instant); null when no source could be read. */
  asOf: string | null;
  /** How each source answered this time. */
  sources: Record<SourceKey, SourceState>;
  /**
   * Why each source has no numbers (null when it was read): "Not switched on
   * yet" when its dashboard's switch is off, else the processing or failure
   * sentence. Every number and visual part from that source is null.
   */
  sourceNotes: Record<SourceKey, string | null>;
  numbers: {
    /** 01 Attendance today: in, out of expected. */
    inToday: OfCount;
    /** 02 Leave: approved leave covering today, half days counting half. */
    onLeaveToday: number | null;
    /** 04 Tickets: overdue right now. */
    ticketsOverdue: number | null;
    /** 05 Projects: behind. */
    projectsBehind: number | null;
    /** 06 People: joined and left this month. */
    joinedThisMonth: number | null;
    leftThisMonth: number | null;
    /** 10 Data health: requests waiting for a decision. */
    waitingForDecision: number | null;
  };
  /** One sentence when attendance processing is not official; null otherwise. */
  attendanceNote: string | null;
  /** 01 Attendance today, where everyone expected is now. Null when not official or not read. */
  todayStates: { in: number; inLate: number; leave: number; notIn: number; toCheck: number; expected: number } | null;
  /** 01 Attendance this month: people in on a usual day, out of expected. Null when it cannot be worked out. */
  usualDay: OfCount | null;
  /** Null only when none of the department sources could be read. */
  departments: DepartmentRow[] | null;
  /** 10 Data health: open items by how long they have waited. */
  waiting: { buckets: Record<AgeBucket, number>; undated: number } | null;
  /** 04 Tickets' days added up by reporting week; whole weeks only, plus this week so far. */
  ticketWeeks: WeekFlow[] | null;
  /** 05 Projects. */
  projects: { running: number; onTrack: number; behind: number; onHold: number; notStartedYet: number } | null;
  /** 10 Data health. */
  trust: {
    peopleMissing: number | null;
    daysToCheck: number | null;
    /** Why daysToCheck is null; null when it is known. */
    daysToCheckNote: string | null;
  } | null;
}
