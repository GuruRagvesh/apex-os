import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { createHash } from 'crypto';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { Prisma, SalesCrmImportRowStatus } from '@prisma/client';
import { PrismaService } from '../../../../prisma/prisma.service';
import { LeadsService } from '../leads.service';
import { CreateLeadDto } from '../leads/dto/create-lead.dto';
import { SalesCrmAuditService } from '../common/sales-crm-audit.service';
import { SalesCrmFileService } from '../common/sales-crm-file.service';
import { SalesCrmMasterDataService } from '../master-data/sales-crm-master-data.service';
import { SALES_CRM_MASTER_ALLOWED_FIELDS, SalesCrmMasterCollection } from '../master-data/sales-crm-master-data.constants';
import { ParsedImportRow, SalesCrmImportFileParser } from './import-file.parser';

const LEAD_HEADERS = new Set(['company','poc','designation','email','phone','alternate_phone','location','linkedin','website','source','priority','entry_type','headquarters','department','company_size','industry','service_interest','technologies','group_owner','initial_notes','lead_score','tags','gender','age','customer_segment','partner_name','qualification_result','branch','income_range']);

@Injectable()
export class SalesCrmImportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly parser: SalesCrmImportFileParser,
    private readonly files: SalesCrmFileService,
    private readonly leads: LeadsService,
    private readonly master: SalesCrmMasterDataService,
    private readonly audit: SalesCrmAuditService,
  ) {}

  async lead(file: Express.Multer.File, dryRun: boolean, actor: any) {
    const parsed = await this.parser.parse(file, 'lead');
    this.assertHeaders(parsed.headers, LEAD_HEADERS);
    const seen = new Set<string>();
    return this.run('leads', parsed.source, parsed.rows, file, dryRun, actor, async (row, rowKey, preview) => {
      const dto = await this.leadDto(row.data);
      if (preview) { await this.leads.validateImport(dto, actor, seen); return null; }
      return this.leads.create(dto, actor, rowKey, { suppressEvents: true });
    });
  }

  async masterData(collection: SalesCrmMasterCollection, file: Express.Multer.File, dryRun: boolean, actor: any) {
    const parsed = await this.parser.parse(file, 'master');
    this.assertHeaders(parsed.headers, new Set(SALES_CRM_MASTER_ALLOWED_FIELDS[collection]));
    const rows = parsed.rows.map((row) => ({ ...row, data: collection === 'contacts' ? row.data : { ...row.data, owner_id: actor.id } }));
    const seen = new Set<string>();
    return this.run(collection, parsed.source, rows, file, dryRun, actor, async (row, _rowKey, preview) => preview ? this.master.validateCreate(collection, row.data, actor, seen) : this.master.create(collection, row.data, actor));
  }

  async history(query: { page: number; pageSize: number }, actor: any, kind: 'leads' | 'master') {
    const where = { importedById: actor.id, ...(kind === 'leads' ? { collection: 'leads' } : { collection: { not: 'leads' } }) };
    const [items, total] = await Promise.all([
      this.prisma.salesCrmImportBatch.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (query.page - 1) * query.pageSize, take: query.pageSize, include: { rows: { orderBy: { rowNumber: 'asc' }, take: 100 } } }),
      this.prisma.salesCrmImportBatch.count({ where }),
    ]);
    return { items: items.map((item) => this.view(item)), pagination: { ...query, total, totalPages: Math.ceil(total / query.pageSize) } };
  }

  private async run(collection: string, source: string, rows: ParsedImportRow[], file: Express.Multer.File, dryRun: boolean, actor: any, create: (row: ParsedImportRow, rowKey: string, preview: boolean) => Promise<any>) {
    const checksum = createHash('sha256').update(file.buffer).digest('hex');
    const replayKey = `crm-import:${actor.id}:${collection}:${dryRun}:${checksum}`;
    const existingKey = await this.prisma.salesCrmIdempotencyKey.findUnique({ where: { key: replayKey } });
    if (existingKey) {
      const replay = await this.prisma.salesCrmImportBatch.findFirst({ where: { id: existingKey.scope.replace('sales-crm-import:', '') }, include: { rows: { orderBy: { rowNumber: 'asc' } } } });
      if (replay) return this.view(replay);
    }
    const batch = await this.prisma.$transaction(async (tx) => {
      const created = await tx.salesCrmImportBatch.create({ data: { collection, source, dryRun, fileName: this.safeName(file.originalname), rowsTotal: rows.length, rowsSucceeded: 0, rowsFailed: 0, status: 'UPLOADED', importedById: actor.id } });
      await tx.salesCrmIdempotencyKey.create({ data: { key: replayKey, scope: `sales-crm-import:${created.id}`, responseHash: checksum } });
      return created;
    }).catch(async (error: any) => {
      if (error?.code !== 'P2002') throw error;
      const raced = await this.prisma.salesCrmIdempotencyKey.findUnique({ where: { key: replayKey } });
      if (!raced) throw error;
      return this.prisma.salesCrmImportBatch.findUniqueOrThrow({ where: { id: raced.scope.replace('sales-crm-import:', '') } });
    });
    const claimed = await this.prisma.salesCrmImportBatch.updateMany({ where: { id: batch.id, status: 'UPLOADED' }, data: { status: 'APPLYING' } });
    if (claimed.count === 0) {
      return this.view(await this.prisma.salesCrmImportBatch.findUniqueOrThrow({ where: { id: batch.id }, include: { rows: { orderBy: { rowNumber: 'asc' } } } }));
    }
    try {
      // Store a canonical MIME (the upload may legitimately arrive as application/csv or octet-stream); the content was already verified.
      const mimetype = file.originalname.toLowerCase().endsWith('.xlsx') ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' : 'text/csv';
      const stored = await this.files.store('imports', batch.id, { ...file, mimetype }, actor.id);
      await this.prisma.salesCrmImportBatch.update({ where: { id: batch.id }, data: { fileId: stored.id } });
    } catch (error) {
      // Nothing was written to the business tables, so release the replay claim: the same file may be retried once storage works.
      await this.prisma.salesCrmIdempotencyKey.deleteMany({ where: { key: replayKey } }).catch(() => undefined);
      await this.audit.record({ actorId: actor.id, action: 'crm.import.failed', entityType: 'sales_crm.import_batch', entityId: batch.id, metadata: { collection, source, rowsTotal: rows.length, reason: 'private_file_storage' } }).catch(() => undefined);
      const failedRows = rows.map((row) => ({ batchId: batch.id, rowNumber: row.rowNumber, status: SalesCrmImportRowStatus.FAILED, message: 'The private import file could not be stored', createdRecordId: null, raw: this.safeRaw(row.data) }));
      if (failedRows.length) await this.prisma.salesCrmImportRow.createMany({ data: failedRows });
      await this.prisma.salesCrmImportBatch.update({ where: { id: batch.id }, data: { rowsSucceeded: 0, rowsFailed: rows.length, status: 'FAILED', errors: [{ message: 'The private import file could not be stored' }] } });
      throw error;
    }
    const results: Array<{ rowNumber: number; status: SalesCrmImportRowStatus; message: string | null; createdRecordId: string | null; raw: Prisma.InputJsonValue }> = [];
    for (const row of rows) {
      try {
        const created: any = await create(row, `${batch.id}:${row.rowNumber}`, dryRun);
        results.push({ rowNumber: row.rowNumber, status: dryRun ? 'SKIPPED' : 'CREATED', message: dryRun ? 'Valid row; no record written during dry run' : null, createdRecordId: created?.id ?? null, raw: this.safeRaw(row.data) });
      } catch (error: any) {
        const duplicate = error instanceof ConflictException || error?.status === 409;
        results.push({ rowNumber: row.rowNumber, status: duplicate ? 'DUPLICATE' : 'FAILED', message: this.safeMessage(error), createdRecordId: null, raw: this.safeRaw(row.data) });
      }
    }
    try {
      return await this.finish(batch.id, collection, source, rows.length, results, dryRun, actor);
    } catch (error) {
      // History could not be written after the rows ran; never leave the batch stuck in APPLYING.
      await this.prisma.salesCrmImportBatch.updateMany({ where: { id: batch.id, status: 'APPLYING' }, data: { status: 'FAILED', errors: [{ message: 'Import history could not be completed' }] } }).catch(() => undefined);
      throw error;
    }
  }

  private async finish(batchId: string, collection: string, source: string, rowsTotal: number, results: Array<{ rowNumber: number; status: SalesCrmImportRowStatus; message: string | null; createdRecordId: string | null; raw: Prisma.InputJsonValue }>, dryRun: boolean, actor: any) {
    await this.prisma.salesCrmImportRow.createMany({ data: results.map((row) => ({ ...row, batchId })) });
    const succeeded = results.filter((row) => row.status === 'CREATED' || (dryRun && row.status === 'SKIPPED')).length;
    const failed = rowsTotal - succeeded;
    const status = dryRun ? 'VALIDATED' : failed === 0 ? 'COMPLETED' : succeeded === 0 ? 'FAILED' : 'PARTIAL';
    const errors = results.filter((row) => row.status === 'FAILED' || row.status === 'DUPLICATE').map(({ rowNumber, message }) => ({ row: rowNumber, message }));
    const done = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.salesCrmImportBatch.update({ where: { id: batchId }, data: { rowsSucceeded: succeeded, rowsFailed: failed, status, errors } });
      await this.audit.record({ actorId: actor.id, action: dryRun ? 'crm.import.validated' : 'crm.import.completed', entityType: 'sales_crm.import_batch', entityId: batchId, metadata: { collection, source, rowsTotal, rowsSucceeded: succeeded, rowsFailed: failed, status } }, tx);
      return updated;
    });
    return this.view({ ...done, rows: results });
  }

  private assertHeaders(headers: string[], allowed: Set<string>) {
    const unknown = headers.filter((header) => !allowed.has(header));
    if (unknown.length) throw new BadRequestException(`Unsupported import headers: ${unknown.join(', ')}`);
  }
  private async leadDto(row: Record<string, string>) {
    // A blank cell is "not provided" (the standalone CRM's value() helper): optional fields such as priority must not see an empty string.
    const v = (key: string) => row[key]?.trim() || undefined;
    const number = (key: string) => { const value = v(key); return value ? Number(value) : undefined; };
    const list = (key: string) => v(key)?.split(',').map((item) => item.trim()).filter(Boolean);
    const dto = plainToInstance(CreateLeadDto, { company: v('company'), poc: v('poc'), designation: v('designation'), email: v('email'), phone: v('phone'), alternatePhone: v('alternate_phone'), location: v('location'), linkedin: v('linkedin'), website: v('website'), leadSource: v('source'), priority: v('priority'), entryType: v('entry_type')?.toUpperCase(), headquarters: v('headquarters'), department: v('department'), companySize: v('company_size'), industry: v('industry'), serviceInterest: v('service_interest'), technologies: list('technologies'), groupOwner: v('group_owner'), initialNotes: v('initial_notes'), score: number('lead_score'), tags: list('tags'), gender: v('gender'), age: number('age'), customerSegment: v('customer_segment'), partnerName: v('partner_name'), qualificationResult: v('qualification_result'), branch: v('branch'), incomeRange: v('income_range') }, { enableImplicitConversion: false });
    const errors = await validate(dto, { whitelist: true, forbidNonWhitelisted: true });
    if (errors.length) throw new BadRequestException(errors.flatMap((error) => Object.values(error.constraints ?? {})).join('; '));
    return dto;
  }
  private safeName(value: string) { return value.replace(/[\\/\0-\x1f\x7f]+/g, '_').trim().slice(0, 255) || 'import'; }
  private safeRaw(value: Record<string, string>) { return Object.fromEntries(Object.entries(value).filter(([key]) => !/password|secret|token|authorization|cookie|api[-_]?key/i.test(key)).map(([key, child]) => [key, String(child).slice(0, 5000)])) as Prisma.InputJsonValue; }
  private safeMessage(error: any) { const response = error?.getResponse?.() ?? error?.response ?? error; const message = response?.message ?? error?.message ?? 'Row validation failed'; return (Array.isArray(message) ? message.join('; ') : String(message)).replace(/\b(c[a-z0-9]{20,}|[0-9a-f]{8}-[0-9a-f-]{27,})\b/gi, '[record]').slice(0, 1000); }
  private view(batch: any) { return { id: batch.id, collection: batch.collection, source: batch.source, dryRun: batch.dryRun, fileName: batch.fileName, rowsTotal: batch.rowsTotal, rowsSucceeded: batch.rowsSucceeded, rowsFailed: batch.rowsFailed, status: batch.status, errors: batch.errors, createdAt: batch.createdAt, rows: batch.rows ?? [] }; }
}
