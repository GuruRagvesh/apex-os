import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createHash } from 'crypto';
import { PrismaService } from '../../../../prisma/prisma.service';
import { SalesAccessService } from '../../../../common/services/sales-access.service';
import { SALES_CRM_ERROR as ACCESS_ERROR } from '../access/sales-crm-access.constants';
import { SalesCrmAuthorizationService } from '../access/sales-crm-authorization.service';
import { evaluateSalesCrmEntitlement } from '../access/sales-crm-entitlement';
import { SalesCrmEventsService } from '../common/sales-crm-events.service';
import { SalesCrmIdempotencyService } from '../common/sales-crm-idempotency.service';
import { parseIdempotencyKey } from '../common/sales-crm-idempotency-key';
import { SalesCrmDeliveryEnvelope } from '../common/sales-crm-common.types';
import { SALES_CRM_ERROR } from '../common/sales-crm-errors';
import { lockLead } from '../common/sales-crm-row-locks';
import { recalculateNextFollowUpAt } from '../followups/followup-recalculate';
import { istDate, istTime } from '../followups/followup-time';
import { LeadAccessPolicy } from '../leads/lead-access.policy';
import { recordActivityMonotonically } from '../leads/lead-activity-clock';
import { leadAccessInclude } from '../leads/lead-includes';
import { renderTemplate, scanPlaceholders } from '../templates/template-renderer';
import { assertPlainText, validateTemplateContent } from '../templates/template-validation';
import {
  COMMUNICATION_ACTIVITY_TYPES,
  COMMUNICATION_ACTIVITY_TYPE_LIST,
  COMMUNICATION_AUDIT_METADATA_KEYS,
  COMMUNICATION_CHANNELS,
  COMMUNICATION_CHANNEL_LABELS,
  COMMUNICATION_IDEMPOTENCY_SCOPE,
  COMMUNICATION_LIMITS,
  COMMUNICATION_PROVIDER_NONE,
  COMMUNICATION_RECORD_KIND,
  COMMUNICATION_RECORD_VERSION,
  COMMUNICATION_STATUS,
  COMMUNICATION_STATUS_LABEL,
  CommunicationChannel,
  DestinationClass,
} from './communication.constants';
import { listDestinations, resolveDestination, ResolvedDestination } from './communication-destination';
import { CommunicationModeResolver } from './communication-mode.resolver';
import { CommunicationRenderContextService, RenderLead, sensitivityOf } from './communication-render-context.service';
import { CommunicationRecordView, toCommunicationRecord } from './communication-response.mapper';
import { CommunicationTemplatesReader, ComposerTemplate } from './communication-templates.reader';
import { CommunicationHistoryQueryDto } from './dto/communication-history-query.dto';
import { CommunicationMessageDto, DispatchCommunicationDto, PreviewCommunicationDto } from './dto/dispatch-communication.dto';

export interface DispatchResult {
  record: CommunicationRecordView;
  status: typeof COMMUNICATION_STATUS;
  label: string;
  followup: { id: string; dueAt: string; nextAction: string; type: string } | null;
  idempotentReplay: boolean;
}

interface PreparedMessage {
  channel: CommunicationChannel;
  destination: { class: DestinationClass; ref: string | null; masked: string | null };
  resolvedDestination: ResolvedDestination | null;
  recipients: Array<{ type: 'user' | 'team' | 'department'; id: string }>;
  followup: { dueAt: Date; nextAction: string; type: string } | null;
}

/** The message after template resolution and single-pass rendering for one viewer. */
interface ComposedMessage {
  subject: string;
  body: string;
  template: ComposerTemplate | null;
  templateEdited: boolean;
  keys: string[];
  hidden: string[];
  unavailable: string[];
  empty: string[];
}

type Db = Prisma.TransactionClient | PrismaService;

const ACTOR_SELECT = { createdBy: { select: { id: true, name: true } } } as const;
const normaliseBody = (value: string) => value.replace(/\r\n?/g, '\n').trim();

/**
 * WP-19 communications, LOG_ONLY (plan sections 6-12). A dispatch writes one immutable `LeadActivity`, an optional
 * follow-up and one audit row in one transaction, and delivers nothing: this service has no delivery dependency at
 * all. The only post-commit step is the existing in-app realtime refresh for a follow-up, exactly as call logs do.
 */
@Injectable()
export class CommunicationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: SalesAccessService,
    private readonly policy: LeadAccessPolicy,
    private readonly events: SalesCrmEventsService,
    private readonly idempotency: SalesCrmIdempotencyService,
    private readonly authz: SalesCrmAuthorizationService,
    private readonly modes: CommunicationModeResolver,
    private readonly templates: CommunicationTemplatesReader,
    private readonly renderContext: CommunicationRenderContextService,
  ) {}

  /** R1: mode only. No configuration names, values, provider hosts or credential state. */
  status() {
    const resolved = this.modes.resolve();
    return {
      mode: resolved.mode,
      reason: resolved.reason,
      statusLabel: resolved.mode === 'DISABLED' ? 'Messaging is turned off' : COMMUNICATION_STATUS_LABEL,
      liveDeliveryAvailable: false,
      channels: COMMUNICATION_CHANNELS.map((channel) => ({ channel, label: COMMUNICATION_CHANNEL_LABELS[channel], mode: resolved.mode, liveAvailable: false, configured: 'not_applicable' as const })),
    };
  }

  /** R3: active composer templates (D-19.5). */
  async listTemplates(channel: CommunicationChannel, category?: string) {
    return { templates: await this.templates.listActive(channel, category) };
  }

  /** R2: what the composer may offer for this lead. Destinations are masked; raw values never leave the server. */
  async context(leadId: string, user: any, channel?: CommunicationChannel) {
    const lead = await this.loadWritableLead(leadId, user);
    const resolved = this.modes.resolve();
    const channels = channel ? [channel] : [...COMMUNICATION_CHANNELS];
    return {
      mode: resolved.mode,
      statusLabel: resolved.mode === 'DISABLED' ? 'Messaging is turned off' : COMMUNICATION_STATUS_LABEL,
      canDispatch: resolved.mode !== 'DISABLED',
      channels: channels.map((c) => ({ channel: c, label: COMMUNICATION_CHANNEL_LABELS[c], hasSubject: c !== 'whatsapp', bodyMax: COMMUNICATION_LIMITS.bodyMax[c] })),
      destinations: Object.fromEntries(channels.map((c) => [c, listDestinations(lead, c).map(({ ref, class: klass, label, masked, valid }) => ({ ref, class: klass, label, masked, valid }))])),
      teamsRecipientsAllowed: true,
    };
  }

  /**
   * R4: server-side preview with this viewer's real data. Read-only. Hidden values render as `[Hidden]` and
   * `meeting_link` as `[Meeting Link Unavailable]`; only their keys are listed.
   */
  async preview(leadId: string, dto: PreviewCommunicationDto, user: any) {
    const lead = await this.loadWritableLead(leadId, user);
    const destination = dto.channel !== 'teams' && dto.destinationRef ? resolveDestination(lead, dto.channel, dto.destinationRef) : null;
    const followupDueAt = dto.followupDueAt ? new Date(dto.followupDueAt) : null;
    const composed = await this.compose(this.prisma, lead, user, dto, { destination, followupDueAt });
    const mode = this.modes.resolve();
    return {
      channel: dto.channel,
      subject: dto.channel === 'whatsapp' ? null : composed.subject,
      body: composed.body,
      length: composed.body.length,
      limit: COMMUNICATION_LIMITS.bodyMax[dto.channel],
      placeholders: composed.keys.map((key) => ({ key, sensitivity: sensitivityOf(key) })),
      hiddenPlaceholders: composed.hidden,
      unavailablePlaceholders: composed.unavailable,
      emptyPlaceholders: composed.empty,
      unknownPlaceholders: [] as string[],
      template: composed.template ? { id: composed.template.id, revision: composed.template.revision, stale: false, edited: composed.templateEdited } : null,
      mode: mode.mode,
      canDispatch: mode.mode !== 'DISABLED' && composed.hidden.length === 0 && composed.unavailable.length === 0 && composed.empty.length === 0,
      statusLabel: COMMUNICATION_STATUS_LABEL,
    };
  }

  /** R5: log a message (LOG_ONLY). `X-Idempotency-Key` is required. */
  async dispatch(leadId: string, dto: DispatchCommunicationDto, user: any, idempotencyHeader?: string): Promise<DispatchResult> {
    const rawKey = parseIdempotencyKey(idempotencyHeader);
    if (!rawKey) throw new BadRequestException({ code: SALES_CRM_ERROR.IDEMPOTENCY_KEY_REQUIRED, message: 'X-Idempotency-Key is required to log a message.' });

    const lead = await this.loadWritableLead(leadId, user);
    const key = `${COMMUNICATION_IDEMPOTENCY_SCOPE}:${leadId}:${user.id}:${rawKey}`;
    const payload = this.fingerprintPayload(leadId, user.id, dto);

    // A completed request with this key: replay it (or 409 for different content) before any other check.
    const claimed = await this.prisma.salesCrmIdempotencyKey.findUnique({ where: { key } });
    if (claimed) return this.replay(leadId, rawKey, claimed, payload, lead, user);

    const mode = this.modes.resolve();
    if (mode.mode === 'DISABLED') throw new ConflictException({ code: SALES_CRM_ERROR.COMMUNICATION_DISABLED, message: 'Messaging is turned off. Nothing was recorded.' });
    if (dto.confirm !== true) throw new BadRequestException({ code: SALES_CRM_ERROR.COMMUNICATION_CONFIRM_REQUIRED, message: 'Confirm the message before it is logged.' });

    // Early, unlocked pass: fast 400/403/404/409 without opening a transaction. The transaction repeats it under locks.
    const prepared = await this.prepare(lead, dto);
    assertDispatchable(await this.compose(this.prisma, lead, user, dto, { destination: prepared.resolvedDestination, followupDueAt: prepared.followup?.dueAt ?? null }));

    let outcome: { result: DispatchResult | null; envelopes: SalesCrmDeliveryEnvelope[] };
    try {
      outcome = await this.prisma.$transaction(async (tx) => {
        // Lock order: lead -> idempotency key -> templates document (FOR SHARE). Concurrent dispatches on one lead
        // serialise on the lead, so a second identical request sees the first one's committed key and replays.
        const viewer = await this.revalidateInTransaction(tx, leadId, user);
        const claim = await this.idempotency.claim(COMMUNICATION_IDEMPOTENCY_SCOPE, key, payload, tx);
        if (claim.replay) return { result: null, envelopes: [] };

        // Authoritative pass on fresh data: the lead row, the template and every placeholder permission as of now.
        const freshLead = await tx.lead.findUnique({ where: { id: leadId }, include: { ...leadAccessInclude(user), phones: { select: { id: true, type: true, normalizedPhone: true } } } });
        if (!freshLead) throw new NotFoundException('Lead not found');
        const destination = prepared.channel === 'teams' ? null : resolveDestination(freshLead, prepared.channel, dto.destinationRef);
        const composed = await this.compose(tx, freshLead, viewer, dto, { destination, followupDueAt: prepared.followup?.dueAt ?? null, lockTemplate: true });
        assertDispatchable(composed);
        const contentHash = createHash('sha256').update(`${prepared.channel}\n${composed.subject}\n${composed.body}`).digest('hex');

        const envelopes: SalesCrmDeliveryEnvelope[] = [];
        const occurredAt = new Date();
        let followup: DispatchResult['followup'] = null;
        if (prepared.followup) {
          const created = await tx.followUp.create({
            data: {
              leadId,
              type: prepared.followup.type,
              nextAction: prepared.followup.nextAction,
              dueAt: prepared.followup.dueAt,
              followupDate: istDate(prepared.followup.dueAt),
              followupTime: istTime(prepared.followup.dueAt),
              status: 'Pending',
              createdById: user.id,
            },
          });
          followup = { id: created.id, dueAt: prepared.followup.dueAt.toISOString(), nextAction: created.nextAction, type: created.type };
          await recalculateNextFollowUpAt(tx, leadId);
          envelopes.push(...(await this.events.record(tx, {
            eventType: 'followup.created', aggregateId: created.id, actorId: user.id, leadId, followupId: created.id,
            title: 'Follow-up Scheduled', message: `Follow-up scheduled for ${freshLead.company}`, actionUrl: `/sales-crm/leads/${leadId}`,
          })));
        }

        const destinationRecord = destination ? { class: destination.class, ref: destination.ref, masked: destination.masked } : prepared.destination;
        const activity = await tx.leadActivity.create({
          data: {
            leadId,
            activityType: COMMUNICATION_ACTIVITY_TYPES[prepared.channel],
            comment: composed.subject || null,
            message: composed.body,
            stage: freshLead.leadStage,
            stageDetails: {
              kind: COMMUNICATION_RECORD_KIND,
              v: COMMUNICATION_RECORD_VERSION,
              channel: prepared.channel,
              mode: 'LOG_ONLY',
              status: COMMUNICATION_STATUS,
              provider: COMMUNICATION_PROVIDER_NONE,
              providerRef: null,
              failureCategory: null,
              destination: destinationRecord,
              ...(prepared.channel === 'teams' ? { recipients: prepared.recipients } : {}),
              templateId: composed.template?.id ?? null,
              templateRevision: composed.template?.revision ?? null,
              templateCategory: composed.template?.category ?? null,
              templateEdited: composed.templateEdited,
              contentHash,
              bodyLength: composed.body.length,
              placeholdersUsed: composed.keys,
              idempotencyKey: rawKey,
              followupId: followup?.id ?? null,
              loggedAt: occurredAt.toISOString(),
            } as Prisma.InputJsonValue,
            createdById: user.id,
            actorDepartmentId: user.departmentId ?? null,
            occurredAt,
            containsSensitiveData: true,
          },
          include: ACTOR_SELECT,
        });
        await recordActivityMonotonically(tx, leadId, occurredAt);

        envelopes.push(...(await this.events.record(tx, {
          eventType: 'lead.communication_logged', aggregateId: leadId, actorId: user.id, leadId,
          title: 'Message logged (not sent)', message: `${COMMUNICATION_CHANNEL_LABELS[prepared.channel]} message logged on ${freshLead.company}; nothing was sent`,
          metadata: auditMetadata({
            activityId: activity.id, channel: prepared.channel, mode: 'LOG_ONLY', status: COMMUNICATION_STATUS,
            templateId: composed.template?.id ?? null, templateRevision: composed.template?.revision ?? null, templateEdited: composed.templateEdited, placeholderKeys: composed.keys,
            contentHash, destinationClass: destinationRecord.class, recipientCount: prepared.channel === 'teams' ? prepared.recipients.length : 1, followupId: followup?.id ?? null,
          }),
        })));

        return { result: this.result(activity, freshLead, user, followup, false, true), envelopes };
      });
    } catch (error) {
      // Two identical requests raced past the pre-check: the loser re-reads the winner's committed result.
      if (!isIdempotencyConflict(error)) {
        const raced = await this.prisma.salesCrmIdempotencyKey.findUnique({ where: { key } }).catch(() => null);
        if (raced) return this.replay(leadId, rawKey, raced, payload, lead, user);
      }
      throw error;
    }

    if (!outcome.result) return this.replay(leadId, rawKey, await this.prisma.salesCrmIdempotencyKey.findUnique({ where: { key } }), payload, lead, user);
    this.events.deliverAfterCommit(outcome.envelopes);
    return outcome.result;
  }

  /** R6: communication records on a lead, newest first, keyset-paged. Read scope with the usual redaction. */
  async history(leadId: string, user: any, query: CommunicationHistoryQueryDto) {
    const lead = await this.access.findAccessibleLead(leadId, user, leadAccessInclude(user), 'read');
    const limit = query.limit ?? COMMUNICATION_LIMITS.historyLimitDefault;
    const where: Prisma.LeadActivityWhereInput = {
      leadId,
      activityType: query.channel ? COMMUNICATION_ACTIVITY_TYPES[query.channel] : { in: [...COMMUNICATION_ACTIVITY_TYPE_LIST] },
      stageDetails: { path: ['kind'], equals: COMMUNICATION_RECORD_KIND },
    };
    if (query.cursor) {
      const anchor = await this.prisma.leadActivity.findFirst({ where: { ...where, id: query.cursor }, select: { id: true, occurredAt: true } });
      if (!anchor) throw new BadRequestException('The history cursor is not valid for this lead.');
      where.OR = [{ occurredAt: { lt: anchor.occurredAt } }, { occurredAt: anchor.occurredAt, id: { lt: anchor.id } }];
    }
    const rows = await this.prisma.leadActivity.findMany({ where, orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }], take: limit + 1, include: ACTOR_SELECT });
    const page = rows.slice(0, limit);
    const known = await this.knownTemplates(page);
    return { items: page.map((row) => toCommunicationRecord(row, lead, user, this.policy, known)), nextCursor: rows.length > limit ? page[page.length - 1].id : null };
  }

  /** R7: one communication record. 404 when it is not on this lead or is not a communication record (no IDOR). */
  async detail(leadId: string, activityId: string, user: any) {
    const lead = await this.access.findAccessibleLead(leadId, user, leadAccessInclude(user), 'read');
    const row = await this.prisma.leadActivity.findFirst({
      where: { id: activityId, leadId, activityType: { in: [...COMMUNICATION_ACTIVITY_TYPE_LIST] }, stageDetails: { path: ['kind'], equals: COMMUNICATION_RECORD_KIND } },
      include: ACTOR_SELECT,
    });
    if (!row) throw new NotFoundException('Communication not found on this lead');
    return { record: toCommunicationRecord(row, lead, user, this.policy, await this.knownTemplates([row])) };
  }

  // ── internals ─────────────────────────────────────────────────────────────

  /** Write scope (404 archived/out of scope as established, 403 former owner) plus the call-log relationship rule. */
  private async loadWritableLead(leadId: string, user: any) {
    const lead = await this.access.findAccessibleLead(leadId, user, { ...leadAccessInclude(user), phones: { select: { id: true, type: true, normalizedPhone: true } } }, 'write');
    if (!this.policy.canMutate(lead, user)) throw new ForbiddenException('Only the lead owner or an admin can log a message on this lead');
    return lead;
  }

  /**
   * Inside the transaction, after locking the lead row: the lead still exists and is not archived, the actor is still
   * active, still holds the Sales CRM workspace and `leads.activity.create`, and still has the owner/Admin
   * relationship (the existing `canMutate` rule, evaluated against the actor's current role; no new role check).
   * Returns the viewer as of now (current role and entitlement), which the placeholder permissions are evaluated with.
   */
  private async revalidateInTransaction(tx: Prisma.TransactionClient, leadId: string, user: any) {
    const locked = await lockLead(tx, leadId);
    if (!locked || locked.deletedAt) throw new NotFoundException('Lead not found');
    const actor = await tx.user.findUnique({ where: { id: user.id }, select: { isActive: true, role: { select: { name: true } } } });
    if (!actor?.isActive) throw new ForbiddenException('Your account is no longer active');
    // Same evaluation the guard runs, but read through this transaction (after the lead lock).
    const loaded = await this.authz.load(tx, user.id);
    const entitlement = loaded ? evaluateSalesCrmEntitlement(loaded.user, loaded.profile, loaded.ctx, this.authz.now()) : null;
    if (!entitlement || !entitlement.hasWorkspaceAccess || !entitlement.actions.includes('leads.activity.create')) {
      throw new ForbiddenException({ code: ACCESS_ERROR.ACTION_REQUIRED, action: 'leads.activity.create', message: 'You do not have permission to perform this Sales CRM action' });
    }
    if (!this.policy.canMutate({ ownerId: locked.ownerId }, { ...user, role: actor.role })) {
      throw new ForbiddenException('Only the lead owner or an admin can log a message on this lead');
    }
    return { ...user, role: actor.role, salesCrmEntitlement: entitlement };
  }

  /**
   * Resolves the template (if any), validates the source text with the WP-18 rules, renders once for this viewer and
   * checks the rendered text again. Manual text (no template) keeps the slice 1 rule: no placeholders at all.
   */
  private async compose(db: Db, lead: RenderLead, viewer: any, dto: CommunicationMessageDto, options: { destination: ResolvedDestination | null; followupDueAt: Date | null; lockTemplate?: boolean }): Promise<ComposedMessage> {
    const channel = dto.channel;
    const hasId = dto.templateId !== undefined;
    const hasRevision = dto.templateRevision !== undefined;
    if (hasId !== hasRevision) {
      throw new BadRequestException({ code: SALES_CRM_ERROR.SETTINGS_INVALID, message: 'A template needs both templateId and templateRevision.', errors: [{ path: hasId ? 'templateRevision' : 'templateId', message: 'is required with a template' }] });
    }
    const template = hasId ? await this.templates.requireUsable(db, { templateId: dto.templateId!, templateRevision: dto.templateRevision!, channel }, { lock: options.lockTemplate }) : null;

    const sourceSubject = dto.subject ?? template?.subject ?? '';
    const sourceBody = dto.body ?? template?.body;
    if (!sourceBody) throw new BadRequestException({ code: SALES_CRM_ERROR.SETTINGS_INVALID, message: 'A message body is required.', errors: [{ path: 'body', message: 'is required' }] });

    // WP-18 plain-text rules on the source: tags, script URLs, control characters, channel limits, single-line subject,
    // no WhatsApp subject, balanced braces and known placeholders only.
    const content = validateTemplateContent({ channel, subject: sourceSubject, body: sourceBody }, { forPreview: true });
    if (channel === 'email' && !content.subject) {
      throw new BadRequestException({ code: SALES_CRM_ERROR.SETTINGS_INVALID, message: 'An email needs a subject.', errors: [{ path: 'subject', message: 'is required for email' }] });
    }
    const keys = scanPlaceholders(content.subject, content.body).keys;
    if (!template && keys.length) {
      throw new BadRequestException({ code: SALES_CRM_ERROR.COMMUNICATION_PLACEHOLDER_UNRESOLVED, message: 'Placeholders can only be used with a template. Replace them with the actual text.', keys });
    }
    const templateEdited = Boolean(template) && (content.subject !== (template!.subject ?? '').trim() || content.body !== normaliseBody(template!.body));

    const context = await this.renderContext.build({ lead, viewer, channel, destination: options.destination, followupDueAt: options.followupDueAt, keys }, db);
    // Single pass: a substituted value is never scanned again, so a value containing `{{...}}` stays literal text.
    const subject = renderTemplate(content.subject, context.values).trim();
    const body = renderTemplate(content.body, context.values).trim();
    if (subject.length > COMMUNICATION_LIMITS.subjectMax) throw renderedTooLong('subject', COMMUNICATION_LIMITS.subjectMax);
    if (body.length > COMMUNICATION_LIMITS.bodyMax[channel]) throw renderedTooLong('body', COMMUNICATION_LIMITS.bodyMax[channel]);
    if (subject) assertPlainText('subject', subject, true);
    assertPlainText('body', body, false);
    return { subject, body, template, templateEdited, keys, hidden: context.hidden, unavailable: context.unavailable, empty: context.empty };
  }

  private async prepare(lead: any, dto: DispatchCommunicationDto): Promise<PreparedMessage> {
    const channel = dto.channel;
    let destination: PreparedMessage['destination'];
    let resolvedDestination: ResolvedDestination | null = null;
    let recipients: PreparedMessage['recipients'] = [];
    if (channel === 'teams') {
      if (dto.destinationRef) throw this.invalidDestination('Teams messages use internal recipients, not a lead destination.');
      recipients = await this.validateTeamsRecipients(dto.recipients ?? []);
      destination = { class: 'internal_recipients', ref: null, masked: null };
    } else {
      if (dto.recipients?.length) throw this.invalidDestination('Recipients are only used for Teams.');
      resolvedDestination = resolveDestination(lead, channel, dto.destinationRef);
      destination = { class: resolvedDestination.class, ref: resolvedDestination.ref, masked: resolvedDestination.masked };
    }

    let followup: PreparedMessage['followup'] = null;
    if (dto.followup) {
      const dueAt = new Date(dto.followup.dueAt);
      if (Number.isNaN(dueAt.getTime()) || dueAt <= new Date()) throw new BadRequestException('Follow-up date must be in the future');
      const nextAction = dto.followup.nextAction.trim();
      if (!nextAction) throw new BadRequestException('Follow-up next action is required');
      followup = { dueAt, nextAction, type: dto.followup.type?.trim() || 'Follow-up' };
    }

    return { channel, destination, resolvedDestination, recipients, followup };
  }

  /** D-19.9: internal ids only, each existing and active. Errors list positions, never names or addresses. */
  private async validateTeamsRecipients(input: Array<{ type: 'user' | 'team' | 'department'; id: string }>) {
    if (input.length < COMMUNICATION_LIMITS.teamsRecipientsMin || input.length > COMMUNICATION_LIMITS.teamsRecipientsMax) {
      throw this.invalidDestination(`Teams messages need ${COMMUNICATION_LIMITS.teamsRecipientsMin}-${COMMUNICATION_LIMITS.teamsRecipientsMax} recipients.`);
    }
    const seen = new Set<string>();
    const duplicates = input.flatMap((r, i) => { const k = `${r.type}:${r.id}`; if (seen.has(k)) return [i]; seen.add(k); return []; });
    if (duplicates.length) throw this.invalidDestination('Some recipients are listed more than once.', duplicates);
    const ids = (type: string) => input.filter((r) => r.type === type).map((r) => r.id);
    const [users, teams, departments] = await Promise.all([
      ids('user').length ? this.prisma.user.findMany({ where: { id: { in: ids('user') }, isActive: true }, select: { id: true } }) : [],
      ids('team').length ? this.prisma.team.findMany({ where: { id: { in: ids('team') }, isActive: true }, select: { id: true } }) : [],
      ids('department').length ? this.prisma.department.findMany({ where: { id: { in: ids('department') } }, select: { id: true } }) : [],
    ]);
    const valid = new Set([...users.map((u) => `user:${u.id}`), ...teams.map((t) => `team:${t.id}`), ...departments.map((d) => `department:${d.id}`)]);
    const bad = input.flatMap((r, i) => (valid.has(`${r.type}:${r.id}`) ? [] : [i]));
    if (bad.length) throw this.invalidDestination('Some recipients do not exist or are not active.', bad);
    return input.map((r) => ({ type: r.type, id: r.id }));
  }

  private invalidDestination(message: string, positions?: number[]) {
    return new BadRequestException({ code: SALES_CRM_ERROR.COMMUNICATION_DESTINATION_INVALID, message, ...(positions ? { positions } : {}) });
  }

  /** The canonical request (plan section 12): as the client sent it, before any normalisation or rendering. */
  private fingerprintPayload(leadId: string, actorId: string, dto: DispatchCommunicationDto) {
    const recipients = [...(dto.recipients ?? [])].map((r) => ({ type: r.type, id: r.id })).sort((a, b) => `${a.type}:${a.id}`.localeCompare(`${b.type}:${b.id}`));
    return {
      leadId, actorId, channel: dto.channel, destinationRef: dto.destinationRef ?? null, recipients,
      templateId: dto.templateId ?? null, templateRevision: dto.templateRevision ?? null, subject: dto.subject ?? null, body: dto.body ?? null,
      followup: dto.followup ? { dueAt: dto.followup.dueAt, nextAction: dto.followup.nextAction, type: dto.followup.type ?? null } : null,
      confirm: dto.confirm,
    };
  }

  private async replay(leadId: string, rawKey: string, claimed: any, payload: unknown, lead: any, user: any): Promise<DispatchResult> {
    if (!claimed || claimed.scope !== COMMUNICATION_IDEMPOTENCY_SCOPE || claimed.responseHash !== this.idempotency.fingerprint(payload)) {
      throw new ConflictException({ code: SALES_CRM_ERROR.IDEMPOTENCY_CONFLICT, message: 'This idempotency key was already used for a different message.' });
    }
    const activity = await this.prisma.leadActivity.findFirst({
      where: { leadId, createdById: user.id, activityType: { in: [...COMMUNICATION_ACTIVITY_TYPE_LIST] }, stageDetails: { path: ['idempotencyKey'], equals: rawKey } },
      include: ACTOR_SELECT,
    });
    if (!activity) throw new ConflictException({ code: SALES_CRM_ERROR.IDEMPOTENCY_CONFLICT, message: 'The result of the first request is unavailable.' });
    const followupId = (activity.stageDetails as any)?.followupId as string | null;
    const row = followupId ? await this.prisma.followUp.findUnique({ where: { id: followupId } }) : null;
    const followup = row ? { id: row.id, dueAt: row.dueAt ? row.dueAt.toISOString() : '', nextAction: row.nextAction, type: row.type } : null;
    const templateId = (activity.stageDetails as any)?.templateId as string | null;
    return this.result(activity, lead, user, followup, true, templateId ? (await this.templates.knownIds()).has(templateId) : true);
  }

  private result(activity: any, lead: any, user: any, followup: DispatchResult['followup'], idempotentReplay: boolean, templateAvailable: boolean): DispatchResult {
    const known = templateAvailable ? undefined : new Set<string>();
    return { record: toCommunicationRecord(activity, lead, user, this.policy, known), status: COMMUNICATION_STATUS, label: COMMUNICATION_STATUS_LABEL, followup, idempotentReplay };
  }

  /** Template ids still present in the WP-18 document, read only when a page references a template. */
  private async knownTemplates(rows: any[]): Promise<Set<string> | undefined> {
    return rows.some((row) => (row.stageDetails as any)?.templateId) ? this.templates.knownIds() : undefined;
  }
}

/**
 * D-19.10, D-19.11 and the slice 2 review: nothing is logged with a hidden value, an unavailable meeting link or an
 * empty placeholder rendered as its `[Label]` fallback. Errors carry keys only, never values.
 */
function assertDispatchable(composed: ComposedMessage) {
  if (composed.hidden.length) {
    throw new ForbiddenException({ code: SALES_CRM_ERROR.COMMUNICATION_PLACEHOLDER_FORBIDDEN, message: 'This message uses details you are not allowed to see.', keys: composed.hidden });
  }
  if (composed.unavailable.length) {
    throw new BadRequestException({ code: SALES_CRM_ERROR.COMMUNICATION_PLACEHOLDER_UNAVAILABLE, message: 'This template needs a value Apex does not have yet (meeting link).', keys: composed.unavailable });
  }
  if (composed.empty.length) {
    throw new BadRequestException({ code: SALES_CRM_ERROR.COMMUNICATION_PLACEHOLDER_EMPTY, message: 'Some details this message uses are empty on the lead. Fill them in or edit the text, then try again.', keys: composed.empty });
  }
}

function renderedTooLong(field: 'subject' | 'body', max: number) {
  return new BadRequestException({ code: SALES_CRM_ERROR.SETTINGS_INVALID, message: `The ${field} is too long once filled in.`, errors: [{ path: field, message: `must be at most ${max} characters after the placeholders are filled in` }] });
}

/** Audit metadata is built from an allow-list: no subject, body, address, phone, rendered value or secret can enter. */
export function auditMetadata(input: Record<string, unknown>): Prisma.InputJsonValue {
  return Object.fromEntries(COMMUNICATION_AUDIT_METADATA_KEYS.map((key) => [key, input[key] ?? null])) as Prisma.InputJsonValue;
}

function isIdempotencyConflict(error: unknown): boolean {
  return error instanceof ConflictException && (error.getResponse() as any)?.code === SALES_CRM_ERROR.IDEMPOTENCY_CONFLICT;
}
