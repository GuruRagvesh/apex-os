import { Injectable, PayloadTooLargeException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../../prisma/prisma.service';
import { SalesCrmAuditService } from '../common/sales-crm-audit.service';
import { SALES_CRM_MASTER_ALLOWED_FIELDS, SalesCrmMasterCollection } from '../master-data/sales-crm-master-data.constants';
import { SalesCrmMasterDataService } from '../master-data/sales-crm-master-data.service';

const BLOCKED = /password|secret|token|credential|storage|migration|legacy|documents/i;
const HIDDEN_FINANCIAL = new Set(['annual_revenue', 'daily_rate', 'commercial_rate', 'payment_terms', 'logistics_value']);

@Injectable()
export class SalesCrmExportsService {
  constructor(private readonly prisma: PrismaService, private readonly master: SalesCrmMasterDataService, private readonly audit: SalesCrmAuditService) {}

  async masterCsv(collection: SalesCrmMasterCollection, actor: any) {
    const first = await this.master.list(collection, { page: 1, pageSize: 100, includeArchived: false } as any);
    if (first.pagination.total > 10_000) throw new PayloadTooLargeException('Export is limited to 10,000 rows');
    const pages = [first];
    for (let page = 2; page <= first.pagination.totalPages; page += 1) pages.push(await this.master.list(collection, { page, pageSize: 100, includeArchived: false } as any));
    const rows = pages.flatMap((page) => page.items);
    const columns = SALES_CRM_MASTER_ALLOWED_FIELDS[collection].filter((column) => !BLOCKED.test(column) && !column.endsWith('_id') && !HIDDEN_FINANCIAL.has(column));
    const csv = [columns.map(this.quote).join(','), ...rows.map((row) => columns.map((column) => this.quote(this.safeCell((row as any)[column]))).join(','))].join('\r\n') + '\r\n';
    const fileName = `${collection}-${new Date().toISOString().slice(0, 10)}.csv`;
    await this.recordGeneratedExport({ collection, format: 'csv', fileName, filters: { archived: false }, rowCount: rows.length, actorId: actor.id });
    return { fileName, content: Buffer.from(csv, 'utf8'), rowCount: rows.length };
  }

  async recordGeneratedExport(input: { collection: string; format: string; fileName: string; filters?: Prisma.InputJsonValue; rowCount: number; actorId: string }) {
    return this.prisma.$transaction(async (tx) => {
      const log = await tx.salesCrmExportLog.create({ data: { collection: input.collection, format: input.format, fileName: input.fileName, filters: input.filters ?? undefined, rowCount: input.rowCount, createdById: input.actorId } });
      await this.audit.record({ actorId: input.actorId, action: 'crm.export.generated', entityType: 'sales_crm.export', entityId: log.id, metadata: { collection: input.collection, format: input.format, fileName: input.fileName, rowCount: input.rowCount, filters: input.filters } }, tx);
      return log;
    });
  }

  private safeCell(value: unknown) { if (value == null) return ''; const text = Array.isArray(value) ? value.join(', ') : String(value); return /^[=+\-@\t\r]/.test(text) ? `'${text}` : text; }
  private quote(value: unknown) { const text = String(value ?? ''); return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text; }
}
