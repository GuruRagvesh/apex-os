// Typed client for the data health page (insights dashboard 10). One request per page.
import { api, unwrap as r } from '@apex/shared-auth';
import type { InsightsEnvelope } from '../insights-types';
import type { DataHealthData } from './data-health-types';

export const getDataHealth = () => r<InsightsEnvelope<DataHealthData>>(api.get('/insights/data-health'));

export const dataHealthKey = ['insights', 'data-health'] as const;
