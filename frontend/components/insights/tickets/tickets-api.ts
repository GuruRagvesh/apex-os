// Typed client for the tickets overview (insights dashboard 04). One request per page.
import { api, unwrap as r } from '@apex/shared-auth';
import type { InsightsEnvelope } from '../insights-types';
import type { TicketsData } from './tickets-types';

export const getTicketsOverview = (date?: string | null) =>
  r<InsightsEnvelope<TicketsData>>(api.get('/insights/tickets', date ? { params: { date } } : undefined));

export const ticketsOverviewKey = (date: string | null) => ['insights', 'tickets', date ?? 'current'] as const;
