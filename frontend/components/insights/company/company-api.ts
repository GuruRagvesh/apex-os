// Typed client for Company today (insights dashboard 09). One request per page.
import { api, unwrap as r } from '@apex/shared-auth';
import type { InsightsEnvelope } from '../insights-types';
import type { CompanyData } from './company-types';

export const getCompanyToday = () => r<InsightsEnvelope<CompanyData>>(api.get('/insights/company'));

export const companyTodayKey = () => ['insights', 'company'] as const;
