import { api, unwrap as r } from '@apex/shared-auth';

export type SalesCrmMasterCollectionPath = 'clients' | 'contacts' | 'trainers' | 'vendors' | 'service-lines' | 'leads-master';
export interface SalesCrmMasterPage<T = Record<string, unknown>> { items: T[]; pagination: { page: number; pageSize: number; total: number; totalPages: number }; }

export const salesCrmMasterDataApi = {
  async listAll<T = Record<string, unknown>>(collection: SalesCrmMasterCollectionPath): Promise<T[]> {
    const first = await r<SalesCrmMasterPage<T>>(api.get(`/sales-crm/database/${collection}`, { params: { page: 1, pageSize: 100 } }));
    if (first.pagination.totalPages <= 1) return first.items;
    const rest = await Promise.all(Array.from({ length: first.pagination.totalPages - 1 }, (_, index) => r<SalesCrmMasterPage<T>>(api.get(`/sales-crm/database/${collection}`, { params: { page: index + 2, pageSize: 100 } }))));
    return [first, ...rest].flatMap((page) => page.items);
  },
  create: <T = Record<string, unknown>>(collection: SalesCrmMasterCollectionPath, data: Record<string, unknown>) => r<T>(api.post(`/sales-crm/database/${collection}`, { data })),
  update: <T = Record<string, unknown>>(collection: SalesCrmMasterCollectionPath, id: string, data: Record<string, unknown>) => r<T>(api.patch(`/sales-crm/database/${collection}/${id}`, { data })),
  archive: <T = Record<string, unknown>>(collection: SalesCrmMasterCollectionPath, id: string, archived: boolean) => r<T>(api.post(`/sales-crm/database/${collection}/${id}/archive`, { archived })),
  searchCompanies: (search: string, limit = 10) => r<{ items: Array<Record<string, unknown>> }>(api.get('/sales-crm/companies/search', { params: { search, limit } })),
  cacheCompany: (name: string, domain?: string) => r<Record<string, unknown>>(api.post('/sales-crm/companies/cache', { name, domain })),
};
