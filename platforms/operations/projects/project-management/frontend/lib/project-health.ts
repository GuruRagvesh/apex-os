// Project health display — owned by this component.
//
// The health itself is decided by the server (projects.service projectHealth,
// using TicketTimingService for overdue). Screens only render it, so the list
// card and the detail page can no longer disagree.

export type ProjectHealthLabel = 'AT_RISK' | 'NEEDS_REVIEW' | 'NO_WORK' | 'COMPLETED' | 'HEALTHY';

export interface ProjectHealth {
  label: ProjectHealthLabel;
  overdue: number;
  inReview: number;
}

export const PROJECT_HEALTH_DISPLAY: Record<ProjectHealthLabel, { text: string; className: string }> = {
  AT_RISK: { text: 'At Risk', className: 'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/20 dark:text-red-400 dark:border-red-800' },
  NEEDS_REVIEW: { text: 'Needs Review', className: 'bg-yellow-50 text-yellow-700 border-yellow-200 dark:bg-yellow-950/20 dark:text-yellow-400 dark:border-yellow-800' },
  NO_WORK: { text: 'No Work', className: 'bg-slate-50 text-slate-600 border-slate-200 dark:bg-slate-800/40 dark:text-slate-400 dark:border-slate-800' },
  COMPLETED: { text: 'Completed', className: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/20 dark:text-blue-400 dark:border-blue-800' },
  HEALTHY: { text: 'Healthy', className: 'bg-green-50 text-green-700 border-green-200 dark:bg-green-950/20 dark:text-green-400 dark:border-green-800' },
};
