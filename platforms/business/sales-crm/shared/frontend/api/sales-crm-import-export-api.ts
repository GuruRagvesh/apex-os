import { api, unwrap as r } from '@apex/shared-auth';
import type { SalesCrmMasterCollectionPath } from './sales-crm-master-data-api';

export interface SalesCrmImportRowResult { rowNumber: number; status: 'CREATED' | 'SKIPPED' | 'FAILED' | 'DUPLICATE'; message?: string | null; createdRecordId?: string | null; }
export interface SalesCrmImportBatch { id: string; collection: string; source: string; dryRun: boolean; fileName: string; rowsTotal: number; rowsSucceeded: number; rowsFailed: number; status: string; errors: Array<{ row: number; message: string }>; createdAt: string; rows: SalesCrmImportRowResult[]; }

async function upload(path: string, file: File, dryRun: boolean) {
  const body = new FormData(); body.append('file', file, file.name);
  // The shared client defaults to JSON; without this header the file would be serialized as JSON and the server would see no upload.
  return r<SalesCrmImportBatch>(api.post(path, body, { params: { dryRun }, headers: { 'Content-Type': 'multipart/form-data' }, timeout: 120000 }));
}
export const salesCrmImportExportApi = {
  leadImport: (file: File, dryRun: boolean) => upload('/sales-crm/imports/leads', file, dryRun),
  masterImport: (collection: SalesCrmMasterCollectionPath, file: File, dryRun: boolean) => upload(`/sales-crm/imports/master/${collection}`, file, dryRun),
  history: (kind: 'leads' | 'master', page = 1, pageSize = 20) => r<{ items: SalesCrmImportBatch[] }>(api.get(`/sales-crm/imports/history/${kind}`, { params: { page, pageSize } })),
  /**
   * The shared client hands back only the response body, so the server's file name is read from the headers while the
   * response is transformed. The server exposes Content-Disposition for exactly this; the fallback keeps the same pattern.
   */
  exportMaster: (collection: SalesCrmMasterCollectionPath) =>
    r<{ blob: Blob; fileName: string }>(api.get(`/sales-crm/exports/master/${collection}`, {
      responseType: 'blob',
      transformResponse: [(data: Blob, headers?: any) => {
        const disposition = String(headers?.['content-disposition'] ?? headers?.get?.('content-disposition') ?? '');
        const named = disposition.match(/filename="?([^";]+)"?/i)?.[1];
        return { blob: data, fileName: named && /^[A-Za-z0-9._-]+$/.test(named) ? named : `${collection}-${new Date().toISOString().slice(0, 10)}.csv` };
      }],
    })),
};
