import { api, unwrap as r } from '@apex/shared-auth';

export type SalesCrmMasterCollectionPath = 'clients' | 'contacts' | 'trainers' | 'vendors' | 'service-lines' | 'leads-master';
export interface SalesCrmMasterPage<T = Record<string, unknown>> { items: T[]; pagination: { page: number; pageSize: number; total: number; totalPages: number }; }

/** Collections whose rows carry a Linked Data column. */
export type SalesCrmLinkedCollectionPath = 'clients' | 'trainers' | 'vendors';
/** What this caller may be told: a count that is not permitted is `null` (never 0), and money is `null` without `deals.amount.view`. */
export interface DatabaseLinkedSummary {
  id: string;
  linkedLeadsCount: number | null;
  linkedDealsCount: number | null;
  linkedRequirementsCount: number | null;
  linkedClientsCount: number | null;
  latestLinkedActivityAt: string | null;
  permittedDealValue: number | null;
}
export interface DatabaseLinkedResponse {
  collection: SalesCrmLinkedCollectionPath;
  /** False when the CRM holds no relation for this collection at all (vendors). */
  supported: boolean;
  permitted: { leads: boolean; deals: boolean; requirements: boolean; clients: boolean; dealValue: boolean };
  /** Only records with at least one permitted linked record. */
  items: DatabaseLinkedSummary[];
}

export const salesCrmMasterDataApi = {
  /** GET /sales-crm/database/:collection/linked-summary (database.view): real, scoped counts for the Linked Data column. */
  linkedSummary: (collection: SalesCrmLinkedCollectionPath, signal?: AbortSignal) => r<DatabaseLinkedResponse>(api.get(`/sales-crm/database/${collection}/linked-summary`, { signal })),
  async listAll<T = Record<string, unknown>>(collection: SalesCrmMasterCollectionPath, includeArchived = false): Promise<T[]> {
    const params = { page: 1, pageSize: 100, ...(includeArchived ? { includeArchived: true } : {}) };
    const first = await r<SalesCrmMasterPage<T>>(api.get(`/sales-crm/database/${collection}`, { params }));
    if (first.pagination.totalPages <= 1) return first.items;
    const rest = await Promise.all(Array.from({ length: first.pagination.totalPages - 1 }, (_, index) => r<SalesCrmMasterPage<T>>(api.get(`/sales-crm/database/${collection}`, { params: { ...params, page: index + 2 } }))));
    return [first, ...rest].flatMap((page) => page.items);
  },
  create: <T = Record<string, unknown>>(collection: SalesCrmMasterCollectionPath, data: Record<string, unknown>) => r<T>(api.post(`/sales-crm/database/${collection}`, { data })),
  update: <T = Record<string, unknown>>(collection: SalesCrmMasterCollectionPath, id: string, data: Record<string, unknown>) => r<T>(api.patch(`/sales-crm/database/${collection}/${id}`, { data })),
  archive: <T = Record<string, unknown>>(collection: SalesCrmMasterCollectionPath, id: string, archived: boolean) => r<T>(api.post(`/sales-crm/database/${collection}/${id}/archive`, { archived })),
  searchCompanies: (search: string, limit = 10) => r<{ items: Array<Record<string, unknown>> }>(api.get('/sales-crm/companies/search', { params: { search, limit } })),
  cacheCompany: (name: string, domain?: string) => r<Record<string, unknown>>(api.post('/sales-crm/companies/cache', { name, domain })),
};
