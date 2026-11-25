import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../../prisma/prisma.service';
import { SALES_CRM_ERROR } from '../common/sales-crm-errors';
import { TEMPLATES_DOCUMENT } from '../settings/settings-documents.repository';
import { CHANNEL_CATEGORY_OPTIONS, PLACEHOLDER_BY_KEY, PlaceholderSensitivity } from '../templates/template-catalog';
import { scanPlaceholders } from '../templates/template-renderer';
import { CommunicationChannel } from './communication.constants';

/**
 * Read-only access to the WP-18 `communication-templates` document for composers (plan 8.1, D-19.5). Templates are
 * company-wide once the route's action gate passes; only active templates are ever returned, and never revision
 * history, actor ids or timestamps. Writes stay with the WP-18 TemplatesService under `crm.settings.manage`.
 */

export interface ComposerTemplate {
  id: string;
  name: string;
  channel: CommunicationChannel;
  category: string;
  subject: string;
  body: string;
  revision: number;
  placeholders: Array<{ key: string; sensitivity: PlaceholderSensitivity }>;
}

interface StoredTemplateShape {
  id: string;
  name: string;
  channel: string;
  category: string;
  subject: string;
  body: string;
  status: string;
  revision: number;
}

type Db = Prisma.TransactionClient | PrismaService;

function templatesOf(config: unknown): StoredTemplateShape[] {
  const templates = (config as any)?.templates;
  return Array.isArray(templates) ? templates : [];
}

function toComposerTemplate(t: StoredTemplateShape): ComposerTemplate {
  const keys = scanPlaceholders(t.subject ?? '', t.body ?? '').keys;
  return {
    id: t.id,
    name: t.name,
    channel: t.channel as CommunicationChannel,
    category: t.category,
    subject: t.subject ?? '',
    body: t.body ?? '',
    revision: t.revision,
    placeholders: keys.map((key) => ({ key, sensitivity: PLACEHOLDER_BY_KEY.get(key)!.sensitivity })),
  };
}

export function templateNotFound(): NotFoundException {
  return new NotFoundException({ code: SALES_CRM_ERROR.TEMPLATE_NOT_FOUND, message: 'That template does not exist.' });
}

@Injectable()
export class CommunicationTemplatesReader {
  constructor(private readonly prisma: PrismaService) {}

  /** R3: active templates of one channel, optionally one category, sorted by name. */
  async listActive(channel: CommunicationChannel, category?: string): Promise<ComposerTemplate[]> {
    if (category !== undefined && !CHANNEL_CATEGORY_OPTIONS[channel].includes(category)) {
      throw new BadRequestException({ code: SALES_CRM_ERROR.SETTINGS_INVALID, message: 'Unknown template category for this channel.', errors: [{ path: 'category', message: `must be one of the ${channel} categories` }] });
    }
    const row = await this.prisma.salesCrmConfiguration.findUnique({ where: { key: TEMPLATES_DOCUMENT }, select: { config: true } });
    return templatesOf(row?.config)
      .filter((t) => t.status === 'active' && t.channel === channel && (!category || t.category === category))
      .sort((a, b) => a.name.localeCompare(b.name, 'en') || a.id.localeCompare(b.id))
      .map(toComposerTemplate);
  }

  /**
   * One template for preview or dispatch, checked against the caller's expectations: 404 when missing, 409
   * SALES_CRM_TEMPLATE_INACTIVE when not active, 409 SALES_CRM_TEMPLATE_STALE when its revision differs, 400 when it
   * belongs to another channel. With `lock`, the document row is read FOR SHARE inside the caller's transaction, so a
   * WP-18 template write (which takes FOR UPDATE on the same row) waits until the dispatch commits, and a write that
   * committed first is seen here.
   */
  async requireUsable(db: Db, input: { templateId: string; templateRevision: number; channel: CommunicationChannel }, options: { lock?: boolean } = {}): Promise<ComposerTemplate> {
    const config = options.lock ? await this.readLocked(db as Prisma.TransactionClient) : (await db.salesCrmConfiguration.findUnique({ where: { key: TEMPLATES_DOCUMENT }, select: { config: true } }))?.config;
    const template = templatesOf(config).find((t) => t.id === input.templateId);
    if (!template) throw templateNotFound();
    if (template.status !== 'active') throw new ConflictException({ code: SALES_CRM_ERROR.TEMPLATE_INACTIVE, message: 'This template is no longer active.' });
    if (template.revision !== input.templateRevision) {
      throw new ConflictException({ code: SALES_CRM_ERROR.TEMPLATE_STALE, message: 'This template changed. Review the updated preview.', currentRevision: template.revision });
    }
    if (template.channel !== input.channel) {
      throw new BadRequestException({ code: SALES_CRM_ERROR.TEMPLATE_CHANNEL_MISMATCH, message: 'This template belongs to another channel.' });
    }
    return toComposerTemplate(template);
  }

  /** Ids of every template in the document (history uses it to say whether a referenced template still exists). */
  async knownIds(): Promise<Set<string>> {
    const row = await this.prisma.salesCrmConfiguration.findUnique({ where: { key: TEMPLATES_DOCUMENT }, select: { config: true } });
    return new Set(templatesOf(row?.config).map((t) => t.id));
  }

  private async readLocked(tx: Prisma.TransactionClient): Promise<unknown> {
    const rows = await tx.$queryRaw<Array<{ config: unknown }>>`SELECT config FROM "sales_crm_configurations" WHERE key = ${TEMPLATES_DOCUMENT} FOR SHARE`;
    return rows[0]?.config ?? null;
  }
}
