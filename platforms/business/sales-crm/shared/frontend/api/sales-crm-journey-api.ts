// Sales CRM: client journey HTTP API, `/api/sales-crm/journey` (leads.view). Read only.

import { api, unwrap as r } from '@apex/shared-auth';
import type { JourneyDetail, JourneyListOptions, JourneyPageResult, JourneyRow } from '../../shared/types/journey';

const base = '/sales-crm/journey';

export const salesCrmJourneyApi = {
  /** Blank filters are not sent. */
  list: (options: JourneyListOptions = {}, signal?: AbortSignal) =>
    r<JourneyPageResult>(api.get(base, { params: Object.fromEntries(Object.entries(options).filter(([, value]) => value)), signal })),
  detail: (kind: JourneyRow['kind'], id: string, signal?: AbortSignal) => r<JourneyDetail>(api.get(`${base}/${kind}/${encodeURIComponent(id)}`, { signal })),
};
