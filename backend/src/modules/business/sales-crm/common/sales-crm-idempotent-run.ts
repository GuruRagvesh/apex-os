import { ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../../prisma/prisma.service';
import { SalesCrmDeliveryEnvelope } from './sales-crm-common.types';
import { SALES_CRM_ERROR } from './sales-crm-errors';
import { SalesCrmEventsService } from './sales-crm-events.service';
import { SalesCrmIdempotencyService } from './sales-crm-idempotency.service';

export interface IdempotentRunDeps {
  prisma: PrismaService;
  idempotency: SalesCrmIdempotencyService;
  events: SalesCrmEventsService;
}

export interface IdempotentRun<T> {
  scope: string;
  actorId: string;
  rawKey?: string;
  payload: unknown;
  /** Finds the result the first request produced, once its key has been claimed. */
  replay: (claimedAt: Date) => Promise<T | null>;
  run: (tx: Prisma.TransactionClient) => Promise<{ result: T; envelopes: SalesCrmDeliveryEnvelope[] }>;
}

/**
 * One request per key, shared by the client and trainer child writes (WP-13). The key is claimed inside the write
 * transaction, so a failed or rolled-back write never consumes it; an identical replay returns the first result; the
 * same key with different content is 409 SALES_CRM_IDEMPOTENCY_CONFLICT; two simultaneous identical requests
 * produce one row. Without a key the write simply runs.
 */
export async function runIdempotently<T>(deps: IdempotentRunDeps, options: IdempotentRun<T>): Promise<T> {
  const { prisma, idempotency, events } = deps;
  const { scope, actorId, rawKey, payload } = options;
  const key = rawKey ? `${scope}:${actorId}:${rawKey}` : undefined;

  if (key) {
    const claimed = await prisma.salesCrmIdempotencyKey.findUnique({ where: { key } });
    if (claimed) return replayOrConflict(deps, options, claimed);
  }

  try {
    const outcome = await prisma.$transaction(async (tx) => {
      if (key && (await idempotency.claim(scope, key, payload, tx)).replay) return null;
      return options.run(tx);
    });
    if (!outcome) {
      const claimed = key ? await prisma.salesCrmIdempotencyKey.findUnique({ where: { key } }) : null;
      if (claimed) return replayOrConflict(deps, options, claimed);
      throw new ConflictException('Idempotent result is unavailable');
    }
    events.deliverAfterCommit(outcome.envelopes);
    return outcome.result;
  } catch (error) {
    // Two identical requests raced: the loser's claim failed on the winner's key. Re-read the winner's result.
    if (key && !isIdempotencyConflict(error)) {
      const claimed = await prisma.salesCrmIdempotencyKey.findUnique({ where: { key } }).catch(() => null);
      if (claimed) {
        const replayed = await replayOrConflict(deps, options, claimed).catch(() => null);
        if (replayed) return replayed;
      }
    }
    throw error;
  }
}

async function replayOrConflict<T>(deps: IdempotentRunDeps, options: IdempotentRun<T>, claimed: { scope: string; responseHash: string; createdAt: Date }): Promise<T> {
  if (claimed.scope !== options.scope || claimed.responseHash !== deps.idempotency.fingerprint(options.payload)) {
    throw new ConflictException({ code: SALES_CRM_ERROR.IDEMPOTENCY_CONFLICT, message: 'This idempotency key was already used for a different request.' });
  }
  const replayed = await options.replay(claimed.createdAt);
  if (!replayed) throw new ConflictException({ code: SALES_CRM_ERROR.IDEMPOTENCY_CONFLICT, message: 'The result of the first request is unavailable.' });
  return replayed;
}

function isIdempotencyConflict(error: unknown): boolean {
  return error instanceof ConflictException && (error.getResponse() as any)?.code === SALES_CRM_ERROR.IDEMPOTENCY_CONFLICT;
}
