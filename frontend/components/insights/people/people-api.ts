// Typed client for the people overview (insights dashboard 06). One request per page.
import { api, unwrap as r } from '@apex/shared-auth';
import type { InsightsEnvelope } from '../insights-types';
import type { PeopleData } from './people-types';

export const getPeopleOverview = (date?: string | null) =>
  r<InsightsEnvelope<PeopleData>>(api.get('/insights/people', date ? { params: { date } } : undefined));

export const peopleOverviewKey = (date: string | null) => ['insights', 'people', date ?? 'current'] as const;
