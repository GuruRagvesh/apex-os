// Response shape of GET /api/insights/data-health (insights dashboard 10), mirrored from
// backend/src/modules/platform/insights/data-health/data-health-insights.types.ts.
// The frontend never imports backend files; keep this copy in step by hand.
import type { DepartmentRef, MonthState, OfCount } from '../insights-types';

export type MissingKey = 'JOINING_DATE' | 'DEPARTMENT' | 'REPORTING_LINE' | 'MANAGER_NOT_FOUND' | 'SHIFT' | 'ATTENDANCE_SETUP' | 'SIGN_IN_OFF_NO_END';
export type Fixer = 'HR' | 'ADMIN' | 'MANAGER';
export type AgeBucket = 'today' | 'oneToThree' | 'fourToSeven' | 'overAWeek';
export type UploadState = 'WORKED' | 'ERRORS' | 'WAITING' | 'IN_PROGRESS' | 'CHECK_AGAIN' | 'CANCELLED';

export interface FixFirstRow {
  key: string;
  problem: string;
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
  at: string;
  rowsOk: number | null;
  rowsWithErrors: number | null;
  state: UploadState;
}

export interface DataHealthData {
  today: string;
  fy: string;
  fyFrom: string;
  fyTo: string;
  numbers: {
    peopleMissing: number;
    daysToCheck: number | null;
    requestsWaiting: number;
    uploadErrors: number;
    monthsOpen: OfCount;
    setupProblems: number;
  };
  daysToCheckNote: string | null;
  fixFirst: FixFirstRow[];
  waiting: { buckets: Record<AgeBucket, number>; undated: number };
  people: MissingPerson[];
  trend: null;
  trendNote: string;
  months: Array<{ month: string; state: MonthState }>;
  uploads: UploadRow[];
}
