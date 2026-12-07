import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'crypto';
import { PrismaService } from '../../../../prisma/prisma.service';
import { SalesCrmAuditService } from '../common/sales-crm-audit.service';
import { SALES_CRM_ERROR } from '../common/sales-crm-errors';
import { SalesCrmEventsService } from '../common/sales-crm-events.service';
import { SalesCrmIdempotencyService } from '../common/sales-crm-idempotency.service';
import { runIdempotently } from '../common/sales-crm-idempotent-run';
import { lockSettingsDocument, lockSettingsName } from '../common/sales-crm-row-locks';
import { findCurrentDocument, historyEntry, insertSnapshot, listSnapshots, SnapshotChangeType, TEMPLATES_DOCUMENT, writeCurrentDocument } from '../settings/settings-documents.repository';
import { CreateTemplateDto, PreviewTemplateDto, TemplateListQueryDto, TemplateStatusDto, TemplateVersionsQueryDto, UpdateTemplateDto } from './dto/template.dto';
import { SAMPLE_VALUES, TEMPLATE_LIMITS, TemplateStatus, templateCatalogue } from './template-catalog';
import { renderTemplate, scanPlaceholders } from './template-renderer';
import { validateTemplateContent } from './template-validation';

export const TEMPLATE_AUDIT_ENTITY = 'sales_crm.communication_template';
export const TEMPLATE_ACTIONS = {
  created: 'crm.template.created',
  updated: 'crm.template.updated',
  activated: 'crm.template.activated',
  deactivated: 'crm.template.deactivated',
} as const;
const CREATE_SCOPE = 'sales-crm.settings.template.create';
const CONTENT_FIELDS = ['name', 'channel', 'category', 'subject', 'body'] as const;

/** One template inside the `communication-templates` document (D2). */
export interface StoredTemplate {
  id: string;
  name: string;
  channel: string;
  category: string;
  subject: string;
  body: string;
  status: TemplateStatus;
  revision: number;
  createdAt: string;
  createdById: string;
  updatedAt: string;
  updatedById: string;
}

type Db = Prisma.TransactionClient | PrismaService;

interface Mutation {
  template: StoredTemplate;
  changeType: SnapshotChangeType;
  action: string;
  reason: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown>;
}

function templateNotFound(): NotFoundException {
  return new NotFoundException({ code: SALES_CRM_ERROR.TEMPLATE_NOT_FOUND, message: 'That template does not exist.' });
}

function nameTaken(): ConflictException {
  return new ConflictException({ code: SALES_CRM_ERROR.TEMPLATE_NAME_TAKEN, message: 'A template with this name already exists for this channel.' });
}

function revisionStale(currentRevision: number): ConflictException {
  return new ConflictException({ code: SALES_CRM_ERROR.SETTINGS_STALE, message: 'This template was changed by someone else. Reload it and try again.', currentRevision });
}

const sameName = (a: string, b: string) => a.toLocaleLowerCase('en') === b.toLocaleLowerCase('en');

function readTemplates(config: unknown): StoredTemplate[] {
  const templates = (config as any)?.templates;
  return Array.isArray(templates) ? (templates as StoredTemplate[]) : [];
}

/**
 * Communication templates (WP-18 routes 9-16, R15). All templates live in one `communication-templates` document in
 * `sales_crm_configurations` (D2, no schema change). Every write takes the document's settings lock and row lock, checks
 * the template's own revision, and writes the document, an immutable snapshot of that template and the audit row in one
 * transaction, so updates to different templates both succeed and updates to the same one are serialised. There is no
 * delete (D11): templates are deactivated. Nothing here sends anything (WP-19).
 */
@Injectable()
export class TemplatesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: SalesCrmAuditService,
    private readonly idempotency: SalesCrmIdempotencyService,
    private readonly events: SalesCrmEventsService,
  ) {}

  catalog() {
    return templateCatalogue();
  }

  async list(query: TemplateListQueryDto) {
    const templates = readTemplates((await findCurrentDocument(this.prisma, TEMPLATES_DOCUMENT))?.config);
    const search = query.search?.toLocaleLowerCase('en');
    const filtered = templates
      .filter((t) => (!query.channel || t.channel === query.channel) && (!query.category || t.category === query.category) && (!query.status || t.status === query.status))
      .filter((t) => !search || t.name.toLocaleLowerCase('en').includes(search))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 25;
    const slice = filtered.slice((page - 1) * pageSize, page * pageSize);
    const names = await this.userNames(this.prisma, slice.map((t) => t.updatedById));
    return {
      items: slice.map((t) => ({ id: t.id, name: t.name, channel: t.channel, category: t.category, status: t.status, revision: t.revision, updatedAt: t.updatedAt, updatedBy: names.get(t.updatedById) ?? null })),
      total: filtered.length,
      page,
      pageSize,
    };
  }

  async get(id: string) {
    const template = readTemplates((await findCurrentDocument(this.prisma, TEMPLATES_DOCUMENT))?.config).find((t) => t.id === id);
    if (!template) throw templateNotFound();
    return this.present(this.prisma, template);
  }

  /** New templates start inactive (D11). An optional X-Idempotency-Key makes a retried create return the first template. */
  async create(dto: CreateTemplateDto, actorId: string, idempotencyKey?: string) {
    const content = validateTemplateContent(dto);
    const reason = dto.reason ?? '';
    return runIdempotently(
      { prisma: this.prisma, idempotency: this.idempotency, events: this.events },
      {
        scope: CREATE_SCOPE,
        actorId,
        rawKey: idempotencyKey,
        payload: { name: content.name, channel: content.channel, category: content.category, subject: content.subject, body: content.body, reason },
        replay: (claimedAt) => this.replayCreate(actorId, content.name, content.channel, claimedAt),
        run: async (tx) => {
          const result = await this.mutate(tx, actorId, (templates) => {
            if (templates.length >= TEMPLATE_LIMITS.templatesMax) {
              throw new BadRequestException({ code: SALES_CRM_ERROR.SETTINGS_INVALID, message: `At most ${TEMPLATE_LIMITS.templatesMax} templates can be kept.`, errors: [{ path: 'templates', message: 'limit reached' }] });
            }
            if (templates.some((t) => t.channel === content.channel && sameName(t.name, content.name))) throw nameTaken();
            const now = new Date().toISOString();
            const template: StoredTemplate = {
              id: `tpl_${randomUUID().replace(/-/g, '')}`,
              name: content.name,
              channel: content.channel,
              category: content.category,
              subject: content.subject,
              body: content.body,
              status: 'inactive',
              revision: 1,
              createdAt: now,
              createdById: actorId,
              updatedAt: now,
              updatedById: actorId,
            };
            templates.push(template);
            return { template, changeType: 'create', action: TEMPLATE_ACTIONS.created, reason, before: null, after: pickContent(template, true) };
          });
          return { result, envelopes: [] };
        },
      },
    );
  }

  async update(id: string, dto: UpdateTemplateDto, actorId: string) {
    const content = validateTemplateContent(dto);
    return this.prisma.$transaction((tx) =>
      this.mutate(tx, actorId, (templates) => {
        const template = templates.find((t) => t.id === id);
        if (!template) throw templateNotFound();
        if (template.revision !== dto.expectedRevision) throw revisionStale(template.revision);
        if (templates.some((t) => t.id !== id && t.channel === content.channel && sameName(t.name, content.name))) throw nameTaken();
        const changed = CONTENT_FIELDS.filter((field) => template[field] !== content[field]);
        // No-op: identical content writes nothing and keeps the revision.
        if (changed.length === 0) return null;
        const before = Object.fromEntries(changed.map((field) => [field, template[field]]));
        Object.assign(template, { name: content.name, channel: content.channel, category: content.category, subject: content.subject, body: content.body });
        bump(template, actorId);
        return { template, changeType: 'update', action: TEMPLATE_ACTIONS.updated, reason: dto.reason ?? '', before, after: Object.fromEntries(changed.map((field) => [field, template[field]])) };
      }, id),
    );
  }

  /** Repeating the current status is a no-op 200 without a new revision. */
  async setStatus(id: string, dto: TemplateStatusDto, actorId: string) {
    return this.prisma.$transaction((tx) =>
      this.mutate(tx, actorId, (templates) => {
        const template = templates.find((t) => t.id === id);
        if (!template) throw templateNotFound();
        if (template.status === dto.status) return null;
        if (template.revision !== dto.expectedRevision) throw revisionStale(template.revision);
        const before = { status: template.status };
        template.status = dto.status;
        bump(template, actorId);
        return { template, changeType: 'status', action: dto.status === 'active' ? TEMPLATE_ACTIONS.activated : TEMPLATE_ACTIONS.deactivated, reason: dto.reason ?? '', before, after: { status: template.status } };
      }, id),
    );
  }

  /** Revisions of one template, newest first. `cursor` is opaque (the previous page's `nextCursor`). */
  async versions(id: string, query: TemplateVersionsQueryDto) {
    const exists = readTemplates((await findCurrentDocument(this.prisma, TEMPLATES_DOCUMENT))?.config).some((t) => t.id === id);
    if (!exists) throw templateNotFound();
    const page = await listSnapshots(this.prisma, TEMPLATES_DOCUMENT, { cursor: query.cursor, limit: query.limit ?? 20, templateId: id });
    return {
      items: page.items.map((row) => {
        const entry = historyEntry(row, true) as ReturnType<typeof historyEntry> & { snapshot: Partial<StoredTemplate> };
        const s = entry.snapshot ?? {};
        return { revision: s.revision ?? null, changedAt: entry.changedAt, changedBy: entry.changedBy, changeType: entry.changeType, reason: entry.reason || null, name: s.name, channel: s.channel, category: s.category, subject: s.subject, body: s.body, status: s.status };
      }),
      nextCursor: page.nextCursor,
    };
  }

  /** Pure: renders a saved template or an inline draft with fixed sample values. Never reads a record, never writes. */
  async preview(dto: PreviewTemplateDto) {
    const draft = dto.channel !== undefined || dto.subject !== undefined || dto.body !== undefined;
    if (dto.templateId && draft) throw previewInvalid('Send either templateId or a draft (channel and body), not both.');
    let source: { channel: string; subject?: string; body: string };
    if (dto.templateId) {
      const template = readTemplates((await findCurrentDocument(this.prisma, TEMPLATES_DOCUMENT))?.config).find((t) => t.id === dto.templateId);
      if (!template) throw templateNotFound();
      source = template;
    } else {
      if (!dto.channel || dto.body === undefined) throw previewInvalid('A draft preview needs channel and body.');
      source = { channel: dto.channel, subject: dto.subject, body: dto.body };
    }
    const content = validateTemplateContent(source, { forPreview: true });
    return { subject: renderTemplate(content.subject, SAMPLE_VALUES), body: renderTemplate(content.body, SAMPLE_VALUES), placeholdersUsed: content.placeholders };
  }

  /**
   * The single write path: settings lock -> document row lock -> read -> change -> CAS write of the document ->
   * snapshot of the changed template -> audit, all in the caller's transaction. A change function returning null is a
   * no-op and writes nothing.
   */
  private async mutate(tx: Prisma.TransactionClient, actorId: string, change: (templates: StoredTemplate[]) => Mutation | null, noopTemplateId?: string) {
    await lockSettingsName(tx, TEMPLATES_DOCUMENT);
    const locked = await lockSettingsDocument(tx, TEMPLATES_DOCUMENT);
    const current = await findCurrentDocument(tx, TEMPLATES_DOCUMENT);
    const templates = readTemplates(current?.config).map((t) => ({ ...t }));
    const mutation = change(templates);
    if (!mutation) {
      const unchanged = templates.find((t) => t.id === noopTemplateId);
      if (!unchanged) throw templateNotFound();
      return this.present(tx, unchanged);
    }
    const documentVersion = locked?.version ?? 0;
    const newVersion = await writeCurrentDocument(tx, TEMPLATES_DOCUMENT, documentVersion, { templates } as unknown as Prisma.InputJsonValue, actorId, locked ? documentVersion : null);
    await insertSnapshot(tx, { documentKey: TEMPLATES_DOCUMENT, version: newVersion, actorId, changeType: mutation.changeType, reason: mutation.reason, templateId: mutation.template.id, snapshot: { ...mutation.template } });
    await this.audit.record(
      {
        actorId,
        action: mutation.action,
        entityType: TEMPLATE_AUDIT_ENTITY,
        entityId: mutation.template.id,
        before: mutation.before,
        after: mutation.after,
        metadata: { reason: mutation.reason || null, revision: mutation.template.revision, channel: mutation.template.channel },
      },
      tx,
    );
    return this.present(tx, mutation.template);
  }

  private async replayCreate(actorId: string, name: string, channel: string, claimedAt: Date) {
    const rows = await this.prisma.salesCrmConfiguration.findMany({
      where: { key: { startsWith: `${TEMPLATES_DOCUMENT}@v` }, updatedById: actorId, createdAt: { gte: new Date(claimedAt.getTime() - 1000) } },
      orderBy: { version: 'asc' },
    });
    const row = rows.find((candidate) => {
      const payload = candidate.config as any;
      return payload?.changeType === 'create' && payload?.snapshot?.channel === channel && sameName(payload?.snapshot?.name ?? '', name);
    });
    const templateId = (row?.config as any)?.templateId;
    if (!templateId) return null;
    return this.get(templateId).catch(() => null);
  }

  private async present(db: Db, template: StoredTemplate) {
    const names = await this.userNames(db, [template.createdById, template.updatedById]);
    return {
      id: template.id,
      name: template.name,
      channel: template.channel,
      category: template.category,
      subject: template.subject,
      body: template.body,
      status: template.status,
      revision: template.revision,
      placeholders: scanPlaceholders(template.subject, template.body).keys,
      createdAt: template.createdAt,
      createdBy: names.get(template.createdById) ?? null,
      updatedAt: template.updatedAt,
      updatedBy: names.get(template.updatedById) ?? null,
    };
  }

  private async userNames(db: Db, ids: string[]): Promise<Map<string, { id: string; name: string }>> {
    const unique = [...new Set(ids.filter(Boolean))];
    if (!unique.length) return new Map();
    // A point lookup by id: system principals (the Deleted account) are included on purpose so history keeps a name.
    const users = await (db as any).user.findMany({ where: { id: { in: unique }, OR: [{ isSystemAccount: false }, { isSystemAccount: true }] }, select: { id: true, name: true } });
    return new Map(users.map((u: { id: string; name: string }) => [u.id, { id: u.id, name: u.name }]));
  }
}

function bump(template: StoredTemplate, actorId: string) {
  template.revision += 1;
  template.updatedAt = new Date().toISOString();
  template.updatedById = actorId;
}

function pickContent(template: StoredTemplate, withStatus = false) {
  return { name: template.name, channel: template.channel, category: template.category, subject: template.subject, body: template.body, ...(withStatus ? { status: template.status } : {}) };
}

function previewInvalid(message: string): BadRequestException {
  return new BadRequestException({ code: SALES_CRM_ERROR.SETTINGS_INVALID, message, errors: [{ path: 'templateId', message }] });
}
