import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../../prisma/prisma.service';
import { SalesCrmDeliveryEnvelope } from '../common/sales-crm-common.types';
import { SALES_CRM_ERROR } from '../common/sales-crm-errors';
import { SalesCrmEventsService } from '../common/sales-crm-events.service';
import { SalesCrmIdempotencyService } from '../common/sales-crm-idempotency.service';
import { parseIdempotencyKey } from '../common/sales-crm-idempotency-key';
import { isFollowupOverdue } from '../followups/followup-logic';
import { DEFAULT_CLIENT_NOTE_VISIBILITY } from './clients.constants';
import { CompleteClientFollowupDto } from './dto/complete-client-followup.dto';
import { CreateClientActivityDto } from './dto/create-client-activity.dto';
import { CreateClientFollowupDto } from './dto/create-client-followup.dto';
import { CreateClientNoteDto } from './dto/create-client-note.dto';

const CREATED_BY = { select: { id: true, name: true } } as const;

interface IdempotentRun<T> {
  scope: string;
  actorId: string;
  rawKey?: string;
  payload: unknown;
  /** Finds the result the first request produced, once its key has been claimed. */
  replay: (claimedAt: Date) => Promise<T | null>;
  run: (tx: Prisma.TransactionClient) => Promise<{ result: T; envelopes: SalesCrmDeliveryEnvelope[] }>;
}

/**
 * Client activities, notes and follow-ups (WP-13 slice 3), ported from the standalone CRM's ClientsService with the
 * approved rules: add needs the child action plus `clients.view` and any client viewer may add (the source had no
 * record scope for these), idempotent replay by request key, a guarded pending-state completion, audit-only events,
 * and no edit, delete, cancel or notification. Client follow-ups live in their own table and never touch a lead's
 * `nextFollowUpAt`.
 */
@Injectable()
export class ClientChildrenService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: SalesCrmEventsService,
    private readonly idempotency: SalesCrmIdempotencyService,
  ) {}

  // ── activities ─────────────────────────────────────────────────────────────

  async addActivity(clientId: string, dto: CreateClientActivityDto, actor: any, idempotencyKey?: string) {
    const rawKey = parseIdempotencyKey(idempotencyKey);
    await this.requireClient(clientId);
    return this.idempotently({
      scope: 'client-activity',
      actorId: actor.id,
      rawKey,
      payload: { clientId, actorId: actor.id, dto },
      replay: async () => {
        const found = await this.prisma.salesCrmClientActivity.findFirst({
          where: { clientId, createdById: actor.id, metadata: { path: ['idempotencyKey'], equals: rawKey } },
          include: { createdBy: CREATED_BY },
        });
        return found ? this.activityView(found) : null;
      },
      run: async (tx) => {
        const activity = await tx.salesCrmClientActivity.create({
          data: {
            clientId,
            activityType: dto.activityType,
            comment: dto.comment.trim(),
            occurredAt: dto.occurredAt ? new Date(dto.occurredAt) : undefined,
            createdById: actor.id,
            metadata: rawKey ? { idempotencyKey: rawKey } : {},
          },
          include: { createdBy: CREATED_BY },
        });
        const envelopes = await this.events.record(tx, {
          eventType: 'client.activity.created', aggregateId: clientId, actorId: actor.id,
          title: 'Client activity added', message: 'An activity was added to a client',
          metadata: { clientId, activityId: activity.id, activityType: activity.activityType },
        });
        return { result: this.activityView(activity), envelopes };
      },
    });
  }

  // ── notes ──────────────────────────────────────────────────────────────────

  async addNote(clientId: string, dto: CreateClientNoteDto, actor: any) {
    await this.requireClient(clientId);
    const outcome = await this.prisma.$transaction(async (tx) => {
      const note = await tx.salesCrmClientNote.create({
        data: { clientId, body: dto.body.trim(), category: dto.category, visibility: dto.visibility ?? DEFAULT_CLIENT_NOTE_VISIBILITY, createdById: actor.id },
        include: { createdBy: CREATED_BY },
      });
      const envelopes = await this.events.record(tx, {
        eventType: 'client.note.created', aggregateId: clientId, actorId: actor.id,
        title: 'Client note added', message: 'A note was added to a client',
        metadata: { clientId, noteId: note.id, visibility: note.visibility },
      });
      return { note, envelopes };
    });
    this.events.deliverAfterCommit(outcome.envelopes);
    const { note } = outcome;
    return { id: note.id, body: note.body, category: note.category, isPinned: note.isPinned, visibility: note.visibility, createdAt: note.createdAt, createdBy: note.createdBy ?? null };
  }

  // ── follow-ups ─────────────────────────────────────────────────────────────

  async addFollowup(clientId: string, dto: CreateClientFollowupDto, actor: any, idempotencyKey?: string) {
    const rawKey = parseIdempotencyKey(idempotencyKey);
    const dueAt = new Date(dto.dueAt);
    if (Number.isNaN(dueAt.getTime())) throw new BadRequestException('dueAt must be a valid date-time');
    if (dueAt.getTime() <= Date.now()) throw new BadRequestException('Follow-up date must be in the future');
    await this.requireClient(clientId);
    return this.idempotently({
      scope: 'client-followup',
      actorId: actor.id,
      rawKey,
      payload: { clientId, actorId: actor.id, dto },
      // The follow-up row has no request-id column, so the first request's row is the newest one this person
      // created for the same client, type, action and due time after the key was claimed.
      replay: async (claimedAt) => {
        const found = await this.prisma.salesCrmClientFollowup.findFirst({
          where: { clientId, createdById: actor.id, type: dto.type, nextAction: dto.nextAction, dueAt, createdAt: { gte: claimedAt } },
          orderBy: { createdAt: 'desc' },
          include: { createdBy: CREATED_BY },
        });
        return found ? this.followupView(found) : null;
      },
      run: async (tx) => {
        const followup = await tx.salesCrmClientFollowup.create({
          data: { clientId, type: dto.type, nextAction: dto.nextAction, comment: dto.comment, dueAt, createdById: actor.id },
          include: { createdBy: CREATED_BY },
        });
        const envelopes = await this.events.record(tx, {
          eventType: 'client.followup.created', aggregateId: clientId, actorId: actor.id,
          title: 'Client follow-up scheduled', message: 'A follow-up was scheduled for a client',
          metadata: { clientId, followupId: followup.id, dueAt: dueAt.toISOString() },
        });
        return { result: this.followupView(followup), envelopes };
      },
    });
  }

  /**
   * Completes a Pending follow-up and records the note as a client activity. The state check is a guarded
   * update (`status = 'Pending'`), so two simultaneous completions leave exactly one winner and a 409 for the other.
   */
  async completeFollowup(clientId: string, followupId: string, dto: CompleteClientFollowupDto, actor: any) {
    await this.requireClient(clientId);
    const existing = await this.prisma.salesCrmClientFollowup.findFirst({ where: { id: followupId, clientId }, select: { id: true, status: true } });
    if (!existing) throw new NotFoundException('Follow-up not found on this client');
    if (existing.status !== 'Pending') throw new BadRequestException('Follow-up is already completed');

    const outcome = await this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const moved = await tx.salesCrmClientFollowup.updateMany({ where: { id: followupId, clientId, status: 'Pending' }, data: { status: 'Completed', completedAt: now } });
      if (moved.count !== 1) {
        throw new ConflictException({ code: SALES_CRM_ERROR.FOLLOWUP_CONFLICT, message: 'The follow-up was completed by someone else. Reload and check its outcome.' });
      }
      const followup = await tx.salesCrmClientFollowup.findUniqueOrThrow({ where: { id: followupId }, include: { createdBy: CREATED_BY } });
      await tx.salesCrmClientActivity.create({
        data: {
          clientId, activityType: 'NOTE', createdById: actor.id, occurredAt: now,
          comment: `Follow-up completed (${followup.type}: ${followup.nextAction}). ${dto.completionNote.trim()}`,
          metadata: { followupId },
        },
      });
      const envelopes = await this.events.record(tx, {
        eventType: 'client.followup.completed', aggregateId: clientId, actorId: actor.id,
        title: 'Client follow-up completed', message: 'A client follow-up was completed',
        metadata: { clientId, followupId },
      });
      return { followup, envelopes };
    });
    this.events.deliverAfterCommit(outcome.envelopes);
    return this.followupView(outcome.followup);
  }

  // ── helpers ────────────────────────────────────────────────────────────────

  private async requireClient(id: string): Promise<void> {
    const found = await this.prisma.salesCrmClient.findFirst({ where: { id, archivedAt: null }, select: { id: true } });
    if (!found) throw new NotFoundException('Client not found');
  }

  /**
   * One request per key. The key is claimed inside the write transaction, so a failed or rolled-back write never
   * consumes it; an identical replay returns the first result; the same key with different content is 409
   * SALES_CRM_IDEMPOTENCY_CONFLICT; two simultaneous identical requests produce one row.
   */
  private async idempotently<T>(options: IdempotentRun<T>): Promise<T> {
    const { scope, actorId, rawKey, payload } = options;
    const key = rawKey ? `${scope}:${actorId}:${rawKey}` : undefined;

    if (key) {
      const claimed = await this.prisma.salesCrmIdempotencyKey.findUnique({ where: { key } });
      if (claimed) return this.replayOrConflict(options, claimed);
    }

    try {
      const outcome = await this.prisma.$transaction(async (tx) => {
        if (key && (await this.idempotency.claim(scope, key, payload, tx)).replay) return null;
        return options.run(tx);
      });
      if (!outcome) {
        const claimed = key ? await this.prisma.salesCrmIdempotencyKey.findUnique({ where: { key } }) : null;
        if (claimed) return this.replayOrConflict(options, claimed);
        throw new ConflictException('Idempotent result is unavailable');
      }
      this.events.deliverAfterCommit(outcome.envelopes);
      return outcome.result;
    } catch (error) {
      // Two identical requests raced: the loser's claim failed on the winner's key. Re-read the winner's result.
      if (key && !this.isIdempotencyConflict(error)) {
        const claimed = await this.prisma.salesCrmIdempotencyKey.findUnique({ where: { key } }).catch(() => null);
        if (claimed) {
          const replayed = await this.replayOrConflict(options, claimed).catch(() => null);
          if (replayed) return replayed;
        }
      }
      throw error;
    }
  }

  private async replayOrConflict<T>(options: IdempotentRun<T>, claimed: { scope: string; responseHash: string; createdAt: Date }): Promise<T> {
    if (claimed.scope !== options.scope || claimed.responseHash !== this.idempotency.fingerprint(options.payload)) {
      throw new ConflictException({ code: SALES_CRM_ERROR.IDEMPOTENCY_CONFLICT, message: 'This idempotency key was already used for a different request.' });
    }
    const replayed = await options.replay(claimed.createdAt);
    if (!replayed) throw new ConflictException({ code: SALES_CRM_ERROR.IDEMPOTENCY_CONFLICT, message: 'The result of the first request is unavailable.' });
    return replayed;
  }

  private isIdempotencyConflict(error: unknown): boolean {
    return error instanceof ConflictException && (error.getResponse() as any)?.code === SALES_CRM_ERROR.IDEMPOTENCY_CONFLICT;
  }

  private activityView(activity: any) {
    return { id: activity.id, activityType: activity.activityType, comment: activity.comment, occurredAt: activity.occurredAt, createdBy: activity.createdBy ?? null };
  }

  private followupView(followup: any) {
    return {
      id: followup.id, type: followup.type, nextAction: followup.nextAction, comment: followup.comment, dueAt: followup.dueAt,
      status: followup.status, completedAt: followup.completedAt, createdBy: followup.createdBy ?? null,
      isOverdue: isFollowupOverdue({ status: followup.status, dueAt: followup.dueAt }, new Date()),
    };
  }
}
