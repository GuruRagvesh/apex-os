/**
 * Response shape of GET /api/insights/data-health.
 *
 * Rules every field follows:
 *  - A number that cannot be worked out is null, never 0.
 *  - No percentages, scores or rankings of people. "X of Y" is two numbers.
 *  - Person lists are sorted A to Z by name.
 *  - No email, no typed manager text: only names and departments.
 */
import type { DepartmentRef, MonthState, OfCount } from '../attendance/attendance-insights.types';
import type { AgeBucket, Fixer, MissingKey, ProblemKey, UploadState } from './data-health.definitions';

export interface FixFirstRow {
  key: ProblemKey;
  problem: string;
  /** Null when it cannot be worked out (shown as —). */
  count: number | null;
  fixer: Fixer;
  pages: string[];
}

export interface MissingPerson {
  userId: string;
  name: string;
  department: DepartmentRef;
  missing: MissingKey[];
}

export interface UploadRow {
  id: string;
  kind: 'ATTENDANCE' | 'ASSET';
  /** When it was uploaded (ISO instant). */
  at: string;
  rowsOk: number | null;
  rowsWithErrors: number | null;
  state: UploadState;
}

export interface DataHealthData {
  /** Company today, 'yyyy-MM-dd'. */
  today: string;
  fy: string;
  fyFrom: string;
  fyTo: string;
  numbers: {
    peopleMissing: number;
    /** Null when attendance processing is not official or the company calendar cannot be resolved. */
    daysToCheck: number | null;
    requestsWaiting: number;
    uploadErrors: number;
    monthsOpen: OfCount;
    setupProblems: number;
  };
  /** Why daysToCheck is null, in one sentence; null when it is known. */
  daysToCheckNote: string | null;
  fixFirst: FixFirstRow[];
  waiting: {
    buckets: Record<AgeBucket, number>;
    /** Open items with no date to measure from (left out of the buckets). */
    undated: number;
  };
  people: MissingPerson[];
  /** Null: past open and fixed counts are not kept (a problem that comes back loses its old fix date). */
  trend: null;
  trendNote: string;
  months: Array<{ month: string; state: MonthState }>;
  uploads: UploadRow[];
}
