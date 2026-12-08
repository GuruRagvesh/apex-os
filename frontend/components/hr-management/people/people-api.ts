// People tab client: one read for the whole tab, and the CSV download.
import { api, unwrap as r } from '@apex/shared-auth';
import type { EmploymentBucket, PeopleTabData } from './people-types';

export interface PeopleFilters {
  from: string;
  to: string;
  departmentId: string;
  type: EmploymentBucket | '';
  search: string;
}

/** Only the parameters that are set. */
export function peopleParams(f: Partial<PeopleFilters>): Record<string, string> {
  return Object.fromEntries(Object.entries(f).filter(([, v]) => typeof v === 'string' && v.trim() !== '').map(([k, v]) => [k, (v as string).trim()]));
}

export const peopleApi = {
  get: (f: Partial<PeopleFilters>) => r<PeopleTabData>(api.get('/hr-analytics/people', { params: peopleParams(f) })),
  /**
   * Authenticated download (a plain link would 401: the token is added by an
   * interceptor). HR and admins only; the server refuses everyone else.
   */
  downloadCsv: async (f: Partial<PeopleFilters>, list: 'moving' | 'everyone', filename: string) => {
    const blob = await r<Blob>(api.get('/hr-analytics/people/export.csv', { params: { ...peopleParams(f), list }, responseType: 'blob' }));
    const url = URL.createObjectURL(blob);
    try {
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
    } finally {
      URL.revokeObjectURL(url);
    }
  },
};

export const peopleKeys = {
  tab: (f: Partial<PeopleFilters>) => ['hr-analytics', 'people', peopleParams(f)] as const,
};
