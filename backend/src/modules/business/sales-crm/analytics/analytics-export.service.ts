import { Injectable } from '@nestjs/common';
import { SalesCrmExportsService } from '../exports/sales-crm-exports.service';
import { AnalyticsService } from './analytics.service';
import { AnalyticsQueryDto } from './dto/analytics-query.dto';

/** Internal record ids never leave in a download (decision D4); the API keeps the ones the screens need to navigate. */
const INTERNAL_ID_KEYS = new Set(['id', 'personId', 'companyId', 'leadId', 'ownerId', 'departmentId', 'employeeId']);

export function stripInternalIds<T>(value: T): T {
  if (Array.isArray(value)) return value.map((item) => stripInternalIds(item)) as unknown as T;
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).filter(([key]) => !INTERNAL_ID_KEYS.has(key)).map(([key, child]) => [key, stripInternalIds(child)])) as T;
  }
  return value;
}

const day = (value: string) => (/^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : value.replace(/[^0-9-]/g, '').slice(0, 10));

/**
 * The Analytics download (E006): the three views the person's entitlement allows, with internal ids removed, generated
 * only after every calculation succeeded, then logged once with the WP-15 export logger. A failure at any point leaves
 * no export log and no file.
 */
@Injectable()
export class AnalyticsExportService {
  constructor(
    private readonly analytics: AnalyticsService,
    private readonly exports: SalesCrmExportsService,
  ) {}

  async build(query: AnalyticsQueryDto, user: any) {
    const [overview, managerAnalysis, leadLifecycle] = await Promise.all([this.analytics.overview(query, user), this.analytics.managers(query, user), this.analytics.lifecycle(query, user)]);
    const payload = stripInternalIds({ filters: query, overview, managerAnalysis, leadLifecycle, generatedAt: new Date().toISOString() });
    const content = Buffer.from(JSON.stringify(payload, null, 2), 'utf8');
    const fileName = `crm-analytics-${day(query.from)}-to-${day(query.to)}.json`;
    const rowCount = overview.companyAnalysis.length + managerAnalysis.personPerformance.length + leadLifecycle.transitions.length;
    await this.exports.recordGeneratedExport({
      collection: 'analytics',
      format: 'json',
      fileName,
      filters: { from: day(query.from), to: day(query.to), leadSource: query.leadSource ?? null, stages: query.stages ?? [], ownerFiltered: Boolean(query.ownerId), departmentFiltered: Boolean(query.departmentId), employeeFiltered: Boolean(query.employeeId) },
      rowCount,
      actorId: user.id,
    });
    return { fileName, content, rowCount };
  }
}
