import { BadRequestException, ConflictException, ForbiddenException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../../prisma/prisma.service';
import { DASHBOARDS, DASHBOARD_KEYS, type DashboardKey, type ReaderKind } from '../insights-dashboards';
import { INSIGHTS_SETTING_KEY } from '../insights-availability.service';
import { REASON_MAX, REASON_MIN } from './insights-switches.dto';

export const SWITCH_CHANGED_ACTION = 'INSIGHTS_SWITCH_CHANGED';
export const SWITCH_ENTITY_TYPE = 'AppSetting';
/** The first try plus up to three retries on a write conflict, then 409. */
const ATTEMPTS = 4;
/** A short random pause before a retry, so two servers retrying together do not collide again. */
const pause = (attempt: number) => new Promise((resolve) => setTimeout(resolve, 10 + Math.random() * 40 * attempt));

export interface SwitchLastChange {
  at: string;
  byId: string;
  byName: string | null;
  reason: string | null;
}

export interface SwitchRow {
  key: DashboardKey;
  on: boolean;
  readers: ReaderKind[];
  lastChange: SwitchLastChange | null;
}

export interface SwitchesView {
  canChange: boolean;
  dashboards: SwitchRow[];
}

type SwitchMap = Record<DashboardKey, boolean>;

const entityId = (key: DashboardKey) => `${INSIGHTS_SETTING_KEY}.${key}`;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The ten switches as stored; anything but `true` is off (the defaults are all off). */
function switchMap(stored: Record<string, unknown>): SwitchMap {
  return Object.fromEntries(DASHBOARD_KEYS.map((k) => [k, stored[k] === true])) as SwitchMap;
}

/**
 * The insights on/off switches: list them and change one.
 *
 * Super Admin only, checked here as well as by the route guards, so a route
 * that forgot @Roles still could not read or write. A change reads the
 * `insights` row, changes one key, upserts the row and writes its audit entry
 * (OperationalEvent) in ONE Serializable transaction: both are saved or
 * neither. A write conflict is retried up to three times after a short
 * random pause, then answered with 409. Changes in
 * this process are queued one after another so parallel requests to one
 * server do not conflict with each other; the transaction still protects
 * changes made by other servers at the same time.
 */
@Injectable()
export class InsightsSwitchesService {
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly prisma: PrismaService) {}

  async list(user: any): Promise<SwitchesView> {
    this.assertSuperAdmin(user);
    const row = await this.prisma.appSetting.findUnique({ where: { key: INSIGHTS_SETTING_KEY } });
    const switches = switchMap(isPlainObject(row?.value) ? row!.value : {});
    const events = await this.prisma.operationalEvent.findMany({
      where: { entityType: SWITCH_ENTITY_TYPE, action: SWITCH_CHANGED_ACTION, entityId: { in: DASHBOARD_KEYS.map(entityId) } },
      orderBy: [{ entityId: 'asc' }, { timestamp: 'desc' }, { id: 'desc' }],
      distinct: ['entityId'],
      select: { entityId: true, actorId: true, timestamp: true, metadata: true, actor: { select: { name: true } } },
    });
    const newest = new Map(events.map((e) => [e.entityId, e]));
    return {
      canChange: true,
      dashboards: DASHBOARD_KEYS.map((key) => {
        const e = newest.get(entityId(key));
        const reason = isPlainObject(e?.metadata) && typeof e!.metadata.reason === 'string' ? e!.metadata.reason : null;
        return {
          key,
          on: switches[key],
          readers: [...DASHBOARDS[key].readers],
          lastChange: e ? { at: e.timestamp.toISOString(), byId: e.actorId, byName: e.actor?.name ?? null, reason } : null,
        };
      }),
    };
  }

  async set(user: any, key: DashboardKey, enabled: boolean, reason: string): Promise<SwitchesView> {
    this.assertSuperAdmin(user);
    const actorId = typeof user?.id === 'string' && user.id ? user.id : null;
    if (!actorId) throw new ForbiddenException('Only a Super Admin can change insights switches.');
    if (typeof key !== 'string' || !Object.prototype.hasOwnProperty.call(DASHBOARDS, key)) throw new BadRequestException('Unknown dashboard');
    if (typeof enabled !== 'boolean') throw new BadRequestException('enabled must be true or false');
    const text = typeof reason === 'string' ? reason.trim() : '';
    if (text.length < REASON_MIN || text.length > REASON_MAX) throw new BadRequestException(`reason must be ${REASON_MIN}–${REASON_MAX} characters`);

    const run = this.queue.then(() => this.save(actorId, user?.role?.id ?? user?.roleId ?? null, key, enabled, text));
    this.queue = run.catch(() => undefined);
    await run;
    return this.list(user);
  }

  private async save(actorId: string, actorRoleId: string | null, key: DashboardKey, enabled: boolean, reason: string): Promise<void> {
    for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
      try {
        await this.prisma.$transaction(async (tx) => {
          const row = await tx.appSetting.findUnique({ where: { key: INSIGHTS_SETTING_KEY } });
          const stored = isPlainObject(row?.value) ? row!.value : {};
          const before = switchMap(stored);
          if (before[key] === enabled) return; // no change, no audit entry
          const after: SwitchMap = { ...before, [key]: enabled };
          // Unknown keys already stored are kept.
          const value = { ...stored, ...after } as Prisma.InputJsonObject;
          await tx.appSetting.upsert({
            where: { key: INSIGHTS_SETTING_KEY },
            create: { key: INSIGHTS_SETTING_KEY, value, updatedBy: actorId },
            update: { value, updatedBy: actorId },
          });
          await tx.operationalEvent.create({
            data: {
              actorId,
              actorRoleId,
              entityType: SWITCH_ENTITY_TYPE,
              entityId: entityId(key),
              action: SWITCH_CHANGED_ACTION,
              fromState: String(before[key]),
              toState: String(enabled),
              beforeValue: before,
              afterValue: after,
              metadata: { dashboard: key, reason, readers: [...DASHBOARDS[key].readers] },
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
    if (user?.role?.name !== 'SUPER_ADMIN') throw new ForbiddenException('Only a Super Admin can view or change insights switches.');
  }
}
