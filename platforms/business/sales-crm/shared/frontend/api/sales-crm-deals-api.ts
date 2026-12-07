// Sales CRM — Deals HTTP API (WP-14): `/api/sales-crm/deals`, ridden on the application's single authenticated client.
// Creating a deal stays on the lead (`salesCrmLeadsApi.addDeal`). An edit always sends `expectedUpdatedAt`.

import { api, unwrap as r } from '@apex/shared-auth';
import type { DealListOptions, DealPage, DealRecord, UpdateDealInput } from '../../shared/types/deals';

/** Only the filters that have a value travel; blank text never becomes `?search=`. */
function clean<T extends object>(params: T): Partial<T> {
  return Object.fromEntries(Object.entries(params).filter(([, value]) => value !== undefined && value !== null && !(typeof value === 'string' && value.trim() === ''))) as Partial<T>;
}

const base = '/sales-crm/deals';

export const salesCrmDealsApi = {
  /** GET /deals (deals.work): the deals of the leads in the caller's scope, with money `null` when hidden. */
  list: (options: DealListOptions = {}, signal?: AbortSignal) => r<DealPage>(api.get(base, { params: clean(options), signal })),
  /** PATCH /deals/:id (deals.work; the lead's owner or an admin): `expectedUpdatedAt` is required, a stale one is 409 SALES_CRM_STALE_RECORD. */
  update: (id: string, data: UpdateDealInput) => r<DealRecord>(api.patch(`${base}/${id}`, data)),
};
