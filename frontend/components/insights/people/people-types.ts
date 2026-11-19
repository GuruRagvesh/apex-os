/**
 * Response shape of GET /api/insights/people, mirrored from the backend
 * (backend/src/modules/platform/insights/people/people-insights.types.ts).
 * The frontend never imports backend files; keep this copy in step by hand.
 */
import type { DepartmentRef } from '../insights-types';

export type StepState = 'DONE' | 'OPEN' | 'NONE';
export type FinalPayState = 'NOT_STARTED' | 'ON_HOLD' | 'READY' | 'RELEASED' | 'CANCELLED' | 'NONE';

export interface MonthPoint {
  month: string;
  countedOn: string | null;
  people: number | null;
  joined: number | null;
  left: number | null;
}

export interface DepartmentCount extends DepartmentRef {
  people: number;
}

export interface ComingRow {
  userId: string;
  name: string;
  department: DepartmentRef;
  kind: 'JOINING' | 'LEAVING' | 'MOVING';
  date: string;
  toDepartment: DepartmentRef | null;
}

export interface ExitRowView {
  exitCaseId: string;
  userId: string;
  name: string;
  department: DepartmentRef;
  lastWorkingDay: string;
  servingNotice: boolean;
  handover: StepState;
  assetsReturned: StepState;
  otherChecks: { done: number; of: number };
  finalPay: FinalPayState;
}

export interface StaffKind {
  kind: string | null;
  people: number;
}

export interface PeopleData {
  date: string;
  today: string;
  isToday: boolean;
  month: { from: string; to: string };
  year: { label: string; from: string; to: string };
  numbers: {
    worksHere: number;
    joinedThisMonth: number;
    leftThisMonth: number;
    servingNotice: number | null;
    onProbation: number | null;
    exitsNotFinished: number | null;
  };
  leftOutNoDates: number;
  countedButSwitchedOff: number | null;
  probationNotRecorded: number | null;
  months: MonthPoint[];
  departments: DepartmentCount[] | null;
  coming: { from: string; to: string; rows: ComingRow[] } | null;
  probationEnding: null;
  probationEndingNote: string;
  exits: ExitRowView[] | null;
  staffKinds: StaffKind[] | null;
}
