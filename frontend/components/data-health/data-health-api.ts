import { api, unwrap as r } from '@apex/shared-auth';

/** Counts only. Mirrors DataHealth in backend analytics/data-health.service.ts. */
export interface DataHealth {
  businessDate: string;
  generatedAt: string;
  attendance: {
    needsReview: { today: number; days1to7: number; days8to30: number; olderThan30: number; total: number };
    unfinalizedBeforeYesterday: number;
  };
  people: {
    active: number;
    missingJoiningDate: number;
    missingEmployeeId: number;
    noSupervisorLink: number;
    unresolvedSupervisorLink: number;
  };
  sessions: { openFromEarlierDays: number; loggedOutButLabelledOpen: number };
  reviews: { waiting: number; waitingOver7Days: number; waitingOver30Days: number };
}

export async function getDataHealth(): Promise<DataHealth> {
  return r(api.get('/analytics/data-health'));
}
