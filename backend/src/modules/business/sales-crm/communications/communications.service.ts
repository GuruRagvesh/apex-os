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
import { scanPlaceholders } from '../templates/template-renderer';
import { validateTemplateContent } from '../templates/template-validation';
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
import { listDestinations, resolveDestination } from './communication-destination';
import { CommunicationModeResolver } from './communication-mode.resolver';
import { CommunicationRecordView, toCommunicationRecord } from './communication-response.mapper';
import { CommunicationHistoryQueryDto } from './dto/communication-history-query.dto';
import { DispatchCommunicationDto } from './dto/dispatch-communication.dto';

export interface DispatchResult {
  record: CommunicationRecordView;
  status: typeof COMMUNICATION_STATUS;
  label: string;
  followup: { id: string; dueAt: string; nextAction: string; type: string } | null;
  idempotentReplay: boolean;
}

interface PreparedMessage {
  channel: CommunicationChannel;
  subject: string;
  body: string;
  destination: { class: DestinationClass; ref: string | null; masked: string | null };
  recipients: Array<{ type: 'user' | 'team' | 'department'; id: string }>;
  followup: { dueAt: Date; nextAction: string; type: string } | null;
}

const ACTOR_SELECT = { createdBy: { select: { id: true, name: true } } } as const;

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

    const prepared = await this.prepare(lead, dto);
    const contentHash = createHash('sha256').update(`${prepared.channel}\n${prepared.subject}\n${prepared.body}`).digest('hex');

    let outcome: { result: DispatchResult | null; envelopes: SalesCrmDeliveryEnvelope[] };
    try {
      outcome = await this.prisma.$transaction(async (tx) => {
        // Lock order: lead -> idempotency key. Concurrent dispatches on one lead serialise here, so a second identical
        // request sees the first one's committed key and replays instead of racing the unique index.
        await this.revalidateInTransaction(tx, leadId, user);
        const claim = await this.idempotency.claim(COMMUNICATION_IDEMPOTENCY_SCOPE, key, payload, tx);
        if (claim.replay) return { result: null, envelopes: [] };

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
            title: 'Follow-up Scheduled', message: `Follow-up scheduled for ${lead.company}`, actionUrl: `/sales-crm/leads/${leadId}`,
          })));
        }

        const activity = await tx.leadActivity.create({
          data: {
            leadId,
            activityType: COMMUNICATION_ACTIVITY_TYPES[prepared.channel],
            comment: prepared.subject || null,
            message: prepared.body,
            stage: lead.leadStage,
            stageDetails: {
              kind: COMMUNICATION_RECORD_KIND,
              v: COMMUNICATION_RECORD_VERSION,
              channel: prepared.channel,
              mode: 'LOG_ONLY',
              status: COMMUNICATION_STATUS,
              provider: COMMUNICATION_PROVIDER_NONE,
              providerRef: null,
              failureCategory: null,
              destination: prepared.destination,
              ...(prepared.channel === 'teams' ? { recipients: prepared.recipients } : {}),
              templateId: null,
              templateRevision: null,
              templateEdited: false,
              contentHash,
              bodyLength: prepared.body.length,
              placeholdersUsed: [],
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
          title: 'Message logged (not sent)', message: `${COMMUNICATION_CHANNEL_LABELS[prepared.channel]} message logged on ${lead.company}; nothing was sent`,
          metadata: auditMetadata({
            activityId: activity.id, channel: prepared.channel, mode: 'LOG_ONLY', status: COMMUNICATION_STATUS, templateId: null, templateRevision: null,
            contentHash, destinationClass: prepared.destination.class, recipientCount: prepared.channel === 'teams' ? prepared.recipients.length : 1, followupId: followup?.id ?? null,
          }),
        })));

        return { result: this.result(activity, lead, user, followup, false), envelopes };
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
    return { items: page.map((row) => toCommunicationRecord(row, lead, user, this.policy)), nextCursor: rows.length > limit ? page[page.length - 1].id : null };
  }

  /** R7: one communication record. 404 when it is not on this lead or is not a communication record (no IDOR). */
  async detail(leadId: string, activityId: string, user: any) {
    const lead = await this.access.findAccessibleLead(leadId, user, leadAccessInclude(user), 'read');
    const row = await this.prisma.leadActivity.findFirst({
      where: { id: activityId, leadId, activityType: { in: [...COMMUNICATION_ACTIVITY_TYPE_LIST] }, stageDetails: { path: ['kind'], equals: COMMUNICATION_RECORD_KIND } },
      include: ACTOR_SELECT,
    });
    if (!row) throw new NotFoundException('Communication not found on this lead');
    return { record: toCommunicationRecord(row, lead, user, this.policy) };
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
  }

  private async prepare(lead: any, dto: DispatchCommunicationDto): Promise<PreparedMessage> {
    const channel = dto.channel;
    // Plain-text rules shared with WP-18 templates: no tags, no script URLs, no control characters, channel limits,
    // single-line subject, no subject on WhatsApp, balanced and known placeholders.
    const content = validateTemplateContent({ channel, subject: dto.subject ?? '', body: dto.body }, { forPreview: true });
    if (channel === 'email' && !content.subject) {
      throw new BadRequestException({ code: SALES_CRM_ERROR.SETTINGS_INVALID, message: 'An email needs a subject.', errors: [{ path: 'subject', message: 'is required for email' }] });
    }
    // Slice 1 logs manual text only. Placeholder rendering with per-viewer authorisation arrives with slice 2, so a
    // known placeholder is refused here: nothing is ever stored with an unrendered `{{...}}` in it.
    const placeholders = scanPlaceholders(content.subject, content.body).keys;
    if (placeholders.length) {
      throw new BadRequestException({ code: SALES_CRM_ERROR.COMMUNICATION_PLACEHOLDER_UNRESOLVED, message: 'Placeholders cannot be logged yet. Replace them with the actual text.', keys: placeholders });
    }

    let destination: PreparedMessage['destination'];
    let recipients: PreparedMessage['recipients'] = [];
    if (channel === 'teams') {
      if (dto.destinationRef) throw this.invalidDestination('Teams messages use internal recipients, not a lead destination.');
      recipients = await this.validateTeamsRecipients(dto.recipients ?? []);
      destination = { class: 'internal_recipients', ref: null, masked: null };
    } else {
      if (dto.recipients?.length) throw this.invalidDestination('Recipients are only used for Teams.');
      const resolved = resolveDestination(lead, channel, dto.destinationRef);
      destination = { class: resolved.class, ref: resolved.ref, masked: resolved.masked };
    }

    let followup: PreparedMessage['followup'] = null;
    if (dto.followup) {
      const dueAt = new Date(dto.followup.dueAt);
      if (Number.isNaN(dueAt.getTime()) || dueAt <= new Date()) throw new BadRequestException('Follow-up date must be in the future');
      const nextAction = dto.followup.nextAction.trim();
      if (!nextAction) throw new BadRequestException('Follow-up next action is required');
      followup = { dueAt, nextAction, type: dto.followup.type?.trim() || 'Follow-up' };
    }

    return { channel, subject: content.subject, body: content.body, destination, recipients, followup };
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

  /** The canonical request (plan section 12): as the client sent it, before any normalisation. */
  private fingerprintPayload(leadId: string, actorId: string, dto: DispatchCommunicationDto) {
    const recipients = [...(dto.recipients ?? [])].map((r) => ({ type: r.type, id: r.id })).sort((a, b) => `${a.type}:${a.id}`.localeCompare(`${b.type}:${b.id}`));
    return {
      leadId, actorId, channel: dto.channel, destinationRef: dto.destinationRef ?? null, recipients,
      templateId: null, templateRevision: null, subject: dto.subject ?? null, body: dto.body,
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
    return this.result(activity, lead, user, followup, true);
  }

  private result(activity: any, lead: any, user: any, followup: DispatchResult['followup'], idempotentReplay: boolean): DispatchResult {
    return { record: toCommunicationRecord(activity, lead, user, this.policy), status: COMMUNICATION_STATUS, label: COMMUNICATION_STATUS_LABEL, followup, idempotentReplay };
  }
}

/** Audit metadata is built from an allow-list: no subject, body, address, phone, rendered value or secret can enter. */
export function auditMetadata(input: Record<string, unknown>): Prisma.InputJsonValue {
  return Object.fromEntries(COMMUNICATION_AUDIT_METADATA_KEYS.map((key) => [key, input[key] ?? null])) as Prisma.InputJsonValue;
}

function isIdempotencyConflict(error: unknown): boolean {
  return error instanceof ConflictException && (error.getResponse() as any)?.code === SALES_CRM_ERROR.IDEMPOTENCY_CONFLICT;
}
