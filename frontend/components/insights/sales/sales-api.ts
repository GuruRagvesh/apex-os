// Typed client for the sales overview (insights dashboard 08). One request per page.
import { api, unwrap as r } from '@apex/shared-auth';
import type { InsightsEnvelope } from '../insights-types';
import type { SalesData } from './sales-types';

export const getSalesOverview = () => r<InsightsEnvelope<SalesData>>(api.get('/insights/sales'));

export const salesOverviewKey = () => ['insights', 'sales'] as const;
