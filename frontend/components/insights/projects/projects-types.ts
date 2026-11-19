// Response of GET /api/insights/projects. Mirrors
// backend/src/modules/platform/insights/projects/projects-insights.types.ts.
import type { DepartmentRef } from '../insights-types';

export interface ProjectRef {
  id: string;
  code: string;
  name: string;
}

export interface ProjectsData {
  today: string;
  month: { from: string; to: string };
  year: { label: string; from: string; to: string };
  numbers: {
    running: number;
    onTrack: number;
    behind: number;
    endThisMonth: number;
    openTickets: number;
    finishedThisYear: number | null;
  };
  finishedThisYearReason: string;
  notRunning: { onHold: number; notStartedYet: number };
  progress: Array<ProjectRef & { done: number; of: number }>;
  ticketsLeftOut: number;
  dueSoon: { until: string; weekTo: string; nextWeekTo: string; rows: Array<ProjectRef & { endDate: string; behind: boolean }> };
  stages: Array<
    ProjectRef & {
      department: DepartmentRef;
      stage: { name: string; endDate: string | null } | null;
      stepsDone: number;
      steps: number;
      endDate: string | null;
      behind: boolean;
    }
  >;
  overdueWork: Array<ProjectRef & { overdue: number; open: number }>;
  late: {
    pastEnd: Array<ProjectRef & { endDate: string; daysPast: number }>;
    notPast: number;
    noEndDate: number;
    finished: number;
    finishedReason: string;
  };
  members: Array<ProjectRef & { people: Array<{ id: string; name: string; role: string }> }>;
  membersLeftOut: number;
}
