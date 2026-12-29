// Export sheet: attendance and leave balance files (GET /hr-analytics/export).
import { api, unwrap as r } from '@apex/shared-auth';
import type { EmploymentBucket } from '../people/people-types';
import { params, save } from './attendance-api';

export type ExportData = 'attendance' | 'leave';
export type ExportFormat = 'xlsx' | 'csv' | 'json';
export interface ExportPerson { id: string; name: string; employeeId: string | null; departmentId: string; type: EmploymentBucket | null; left: boolean }
export interface ExportFilters { dateRanges: string; departmentId: string; type: string; people: string[] }

/** The most people one export can name; more than that is a department or everyone. */
export const MAX_PEOPLE = 100;

/** A refused download answers with JSON inside the blob: its message, as HR should read it. */
export async function blobMessage(error: unknown): Promise<string | null> {
  const e = error as { response?: { data?: unknown }; data?: unknown } | null;
  const body = e?.response?.data ?? e?.data;
  try {
    const data = body instanceof Blob ? JSON.parse(await body.text()) : body;
    const m = (data as { message?: unknown } | null)?.message;
    return typeof m === 'string' ? m : Array.isArray(m) && typeof m[0] === 'string' ? m[0] : null;
  } catch {
    return null;
  }
}

/** Server file name when the browser may read it; the same words otherwise. */
const nameOf = (data: ExportData[], format: ExportFormat[], zip: boolean, when: string) =>
  zip ? `apex-export-${when}.zip` : `${data[0] === 'leave' ? 'leave-balances' : 'attendance'}-${when}.${format[0]}`;

export const exportApi = {
  people: () => r<{ scope: 'COMPANY' | 'TEAM'; people: ExportPerson[] }>(api.get('/hr-analytics/export/people')),
  /** One file, or one zip with every file. `when` names it, such as "2026-12-01-to-2026-12-29". */
  download: async (f: ExportFilters, data: ExportData[], format: ExportFormat[], zip: boolean, when: string) => {
    const blob = await r<Blob>(api.get('/hr-analytics/export', {
      params: params({ dateRanges: f.dateRanges, departmentId: f.departmentId, type: f.type, people: f.people.join(','), data: data.join(','), format: format.join(','), zip: zip ? 'true' : undefined }),
      responseType: 'blob',
      timeout: 180_000,
    }));
    await save(blob, nameOf(data, format, zip, when));
  },
};
