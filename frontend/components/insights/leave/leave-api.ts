// Typed client for the leave overview (insights dashboard 02). One request per page.
import { api, unwrap as r } from '@apex/shared-auth';
import type { InsightsEnvelope } from '../insights-types';
import type { LeaveData } from './leave-types';

export const getLeaveOverview = (date?: string | null) =>
  r<InsightsEnvelope<LeaveData>>(api.get('/insights/leave', date ? { params: { date } } : undefined));

export const leaveOverviewKey = (date: string | null) => ['insights', 'leave', date ?? 'current'] as const;
