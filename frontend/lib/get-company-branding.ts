import { cache } from 'react';
import { fallbackBranding, type CompanyBranding } from './company-branding-data';

export const getCompanyBranding = cache(async (): Promise<CompanyBranding> => {
  const host = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001').replace(/\/+$/, '').replace(/\/api$/, '');
  const api = host + '/api';
  try {
    const response = await fetch(api + '/settings/branding', {
      cache: 'no-store',
      signal: AbortSignal.timeout(2000),
    });
    if (!response.ok) return fallbackBranding;
    const values = await response.json();
    if (Object.keys(fallbackBranding).some(key => typeof values?.[key] !== 'string')) return fallbackBranding;
    return values;
  } catch {
    return fallbackBranding;
  }
});
