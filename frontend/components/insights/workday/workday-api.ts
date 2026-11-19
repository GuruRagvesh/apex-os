// Typed client for the workday overview (insights dashboard 03). One request per page.
import { api, unwrap as r } from '@apex/shared-auth';
import type { InsightsEnvelope } from '../insights-types';
import type { WorkdayData } from './workday-types';

export const getWorkdayOverview = (date?: string | null) =>
  r<InsightsEnvelope<WorkdayData>>(api.get('/insights/workday', date ? { params: { date } } : undefined));

export const workdayOverviewKey = (date: string | null) => ['insights', 'workday', date ?? 'current'] as const;
