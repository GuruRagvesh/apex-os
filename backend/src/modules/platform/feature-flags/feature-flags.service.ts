import { BadRequestException, ConflictException, ForbiddenException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import {
  FEATURE_FLAGS,
  FEATURE_FLAG_CHANGED_ACTION,
  FEATURE_FLAG_ENTITY_TYPE,
  FEATURE_FLAG_SETTING_KEY,
  isFeatureFlag,
  type FeatureFlag,
  type FeatureFlagMap,
} from './feature-flags.definitions';
import { REASON_MAX, REASON_MIN } from './feature-flags.dto';

/** The first try plus up to three retries on a write conflict, then 409. */
const ATTEMPTS = 4;
const pause = (attempt: number) => new Promise((resolve) => setTimeout(resolve, 10 + Math.random() * 40 * attempt));

export interface FeatureFlagLastChange {
  at: string;
  byId: string;
  byName: string | null;
  reason: string | null;
}

export interface FeatureFlagRow {
  key: FeatureFlag;
  on: boolean;
  lastChange: FeatureFlagLastChange | null;
}

export interface FeatureFlagsView {
  flags: FeatureFlagRow[];
}

const entityId = (flag: FeatureFlag) => `${FEATURE_FLAG_SETTING_KEY}.${flag}`;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The five switches as stored; anything but `true` is off. */
function flagMap(stored: Record<string, unknown>): FeatureFlagMap {
  return Object.fromEntries(FEATURE_FLAGS.map((k) => [k, stored[k] === true])) as FeatureFlagMap;
}

/**
 * Feature switches: read them (any server code) and change one (Super Admin).
 *
 * Same pattern as the removed Insights switches: the role is checked here as
 * well as by @Roles; a change upserts the row and writes its audit entry
 * (OperationalEvent, action FEATURE_FLAG_CHANGED) in ONE Serializable
 * transaction; a write conflict is retried, then answered with 409; changes in
 * this process are queued one after another.
 */
@Injectable()
export class FeatureFlagsService {
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly prisma: PrismaService) {}

  async getAll(): Promise<FeatureFlagMap> {
    const row = await this.prisma.appSetting.findUnique({ where: { key: FEATURE_FLAG_SETTING_KEY } });
    return flagMap(isPlainObject(row?.value) ? row!.value : {});
  }

  async isOn(flag: FeatureFlag): Promise<boolean> {
    if (!isFeatureFlag(flag)) return false;
    return (await this.getAll())[flag];
  }

  async list(user: any): Promise<FeatureFlagsView> {
    this.assertSuperAdmin(user);
    const flags = await this.getAll();
    const events = await this.prisma.operationalEvent.findMany({
      where: { entityType: FEATURE_FLAG_ENTITY_TYPE, action: FEATURE_FLAG_CHANGED_ACTION, entityId: { in: FEATURE_FLAGS.map(entityId) } },
      orderBy: [{ entityId: 'asc' }, { timestamp: 'desc' }, { id: 'desc' }],
      distinct: ['entityId'],
      select: { entityId: true, actorId: true, timestamp: true, metadata: true, actor: { select: { name: true } } },
    });
    const newest = new Map(events.map((e) => [e.entityId, e]));
    return {
      flags: FEATURE_FLAGS.map((key) => {
        const e = newest.get(entityId(key));
        const reason = isPlainObject(e?.metadata) && typeof e!.metadata.reason === 'string' ? e!.metadata.reason : null;
        return {
          key,
          on: flags[key],
          lastChange: e ? { at: e.timestamp.toISOString(), byId: e.actorId, byName: e.actor?.name ?? null, reason } : null,
        };
      }),
    };
  }

  async set(user: any, flag: FeatureFlag, enabled: boolean, reason: string): Promise<FeatureFlagsView> {
    this.assertSuperAdmin(user);
    const actorId = typeof user?.id === 'string' && user.id ? user.id : null;
    if (!actorId) throw new ForbiddenException('Only a Super Admin can change feature switches.');
    if (!isFeatureFlag(flag)) throw new BadRequestException('Unknown feature switch');
    if (typeof enabled !== 'boolean') throw new BadRequestException('enabled must be true or false');
    const text = typeof reason === 'string' ? reason.trim() : '';
    if (text.length < REASON_MIN || text.length > REASON_MAX) throw new BadRequestException(`reason must be ${REASON_MIN}-${REASON_MAX} characters`);

    const run = this.queue.then(() => this.save(actorId, user?.role?.id ?? user?.roleId ?? null, flag, enabled, text));
    this.queue = run.catch(() => undefined);
    await run;
    return this.list(user);
  }

  private async save(actorId: string, actorRoleId: string | null, flag: FeatureFlag, enabled: boolean, reason: string): Promise<void> {
    for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
      try {
        await this.prisma.$transaction(async (tx) => {
          const row = await tx.appSetting.findUnique({ where: { key: FEATURE_FLAG_SETTING_KEY } });
          const stored = isPlainObject(row?.value) ? row!.value : {};
          const before = flagMap(stored);
          if (before[flag] === enabled) return; // no change, no audit entry
          const after: FeatureFlagMap = { ...before, [flag]: enabled };
          const value = { ...stored, ...after } as Prisma.InputJsonObject; // unknown stored keys are kept
          await tx.appSetting.upsert({
            where: { key: FEATURE_FLAG_SETTING_KEY },
            create: { key: FEATURE_FLAG_SETTING_KEY, value, updatedBy: actorId },
            update: { value, updatedBy: actorId },
          });
          await tx.operationalEvent.create({
            data: {
              actorId,
              actorRoleId,
              entityType: FEATURE_FLAG_ENTITY_TYPE,
              entityId: entityId(flag),
              action: FEATURE_FLAG_CHANGED_ACTION,
              fromState: String(before[flag]),
              toState: String(enabled),
              beforeValue: before,
              afterValue: after,
              metadata: { flag, reason },
            },
          });
        }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
        return;
      } catch (error: any) {
        if (!['P2034', 'P2002'].includes(error?.code)) throw error;
        if (attempt + 1 < ATTEMPTS) await pause(attempt + 1);
      }
    }
    throw new ConflictException('Another change was saved at the same time; please try again.');
  }

  private assertSuperAdmin(user: any): void {
    if (user?.role?.name !== 'SUPER_ADMIN') throw new ForbiddenException('Only a Super Admin can view or change feature switches.');
  }
}
