// Typed client for the assets overview (insights dashboard 07). One request per page.
import { api, unwrap as r } from '@apex/shared-auth';
import type { InsightsEnvelope } from '../insights-types';
import type { AssetsData } from './assets-types';

export const getAssetsOverview = (month?: string | null) =>
  r<InsightsEnvelope<AssetsData>>(api.get('/insights/assets', month ? { params: { month } } : undefined));

export const assetsOverviewKey = (month: string | null) => ['insights', 'assets', month ?? 'current'] as const;
