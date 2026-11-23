/**
 * Insights switches (admin on/off screen): unit checks, no database.
 *
 *  - every handler carries JwtAuthGuard + RolesGuard and @Roles(SUPER_ADMIN)
 *    only, and RolesGuard on that metadata refuses every other role, with or
 *    without the HR flag;
 *  - the service refuses the same users itself, before any database access;
 *  - the DTOs refuse unknown dashboards, a non-boolean `enabled`, a missing,
 *    short or long reason, and extra fields (main.ts pipe options);
 *  - the audit entry: actor from user.id (no `sub` needed), entity, action,
 *    from/to, full before/after maps, metadata; a no-op writes nothing; other
 *    switches and unknown stored keys are kept;
 *  - write conflicts are retried, then answered with 409.
 */
import 'reflect-metadata';
import { BadRequestException, ConflictException, ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { RolesGuard } from '../../src/shared/guards/roles.guard';
import { JwtAuthGuard } from '../../src/shared/guards/jwt-auth.guard';
import { ROLES_KEY } from '../../src/shared/decorators/roles.decorator';
import { DASHBOARD_KEYS } from '../../src/modules/platform/insights/insights-dashboards';
import { InsightsSwitchesController } from '../../src/modules/platform/insights/switches/insights-switches.controller';
import { InsightsSwitchesService } from '../../src/modules/platform/insights/switches/insights-switches.service';
import { SetSwitchDto, SwitchParamDto } from '../../src/modules/platform/insights/switches/insights-switches.dto';

const SUPER = { id: 'u-super', role: { id: 'r-super', name: 'SUPER_ADMIN' }, isHR: false };
const REFUSED_ROLES = ['ADMIN', 'EMPLOYEE', 'INTERN', 'TEAM_LEAD', 'MANAGER'];
const REFUSED_USERS = REFUSED_ROLES.flatMap((name) => [false, true].map((isHR) => ({ id: `u-${name}-${isHR}`, role: { name }, isHR })));

const ALL_OFF = Object.fromEntries(DASHBOARD_KEYS.map((k) => [k, false]));

/** A fake Prisma whose transaction records what it was asked to write. */
function fakePrisma(stored: Record<string, unknown> | null) {
  const writes = { upserts: [] as any[], events: [] as any[] };
  const tx = {
    appSetting: {
      findUnique: jest.fn(async () => (stored ? { key: 'insights', value: stored } : null)),
      upsert: jest.fn(async (args: any) => { writes.upserts.push(args); return { value: args.update.value }; }),
    },
    operationalEvent: { create: jest.fn(async (args: any) => { writes.events.push(args); return args.data; }) },
  };
  const prisma = {
    $transaction: jest.fn(async (fn: any, _opts: any) => fn(tx)),
    appSetting: { findUnique: jest.fn(async () => (stored ? { key: 'insights', value: stored } : null)) },
    operationalEvent: { findMany: jest.fn(async () => []) },
  };
  return { prisma, tx, writes };
}

/** Throws on any property access: proves a path never reaches the database. */
const noDatabase = new Proxy({}, { get: () => { throw new Error('unexpected database access'); } });

describe('insights switches: route guards', () => {
  const handlers = ['list', 'set'] as const;

  it('the controller is behind JwtAuthGuard and RolesGuard', () => {
    const guards = Reflect.getMetadata(GUARDS_METADATA, InsightsSwitchesController) ?? [];
    expect(guards).toEqual(expect.arrayContaining([JwtAuthGuard, RolesGuard]));
    expect(guards.indexOf(JwtAuthGuard)).toBeLessThan(guards.indexOf(RolesGuard));
  });

  it('every handler on the controller carries @Roles(SUPER_ADMIN) and nothing else', () => {
    const proto = InsightsSwitchesController.prototype as any;
    const methods = Object.getOwnPropertyNames(proto).filter((n) => n !== 'constructor' && typeof proto[n] === 'function');
    expect(methods.sort()).toEqual([...handlers].sort());
    for (const name of methods) {
      expect(Reflect.getMetadata(ROLES_KEY, proto[name])).toEqual(['SUPER_ADMIN']);
    }
  });

  it('RolesGuard on that metadata lets only SUPER_ADMIN through (HR flag or not)', () => {
    const guard = new RolesGuard(new Reflector());
    const ctx = (user: any, handler: any): ExecutionContext => ({
      switchToHttp: () => ({ getRequest: () => ({ user }) }),
      getHandler: () => handler,
      getClass: () => InsightsSwitchesController,
    }) as unknown as ExecutionContext;
    for (const name of handlers) {
      const handler = (InsightsSwitchesController.prototype as any)[name];
      expect(guard.canActivate(ctx(SUPER, handler))).toBe(true);
      expect(guard.canActivate(ctx({ ...SUPER, isHR: true }, handler))).toBe(true);
      for (const user of REFUSED_USERS) expect(guard.canActivate(ctx(user, handler))).toBe(false);
      expect(guard.canActivate(ctx(undefined, handler))).toBe(false);
    }
  });
});

describe('insights switches: the service checks the role itself', () => {
  const service = new InsightsSwitchesService(noDatabase as any);

  it.each(REFUSED_USERS.map((u) => [`${u.role.name}${u.isHR ? ' + HR' : ''}`, u]))('refuses %s on list and set before any database access', async (_label, user) => {
    await expect(service.list(user)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.set(user, 'people', true, 'a valid reason')).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('refuses no user and a user with a role string instead of a role row', async () => {
    await expect(service.list(undefined)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.set({ id: 'x', role: 'SUPER_ADMIN' }, 'people', true, 'a valid reason')).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('refuses a Super Admin without an id (no actor, no write)', async () => {
    await expect(service.set({ sub: 'u-super', role: { name: 'SUPER_ADMIN' } }, 'people', true, 'a valid reason')).rejects.toBeInstanceOf(ForbiddenException);
  });
});

describe('insights switches: validation', () => {
  const opts = { whitelist: true, forbidNonWhitelisted: true };
  const errorsOf = async (cls: any, plain: unknown) => validate(plainToInstance(cls, plain) as object, opts);

  it.each(['foo', '__proto__', 'Attendance', 'constructor', 'data-health', ''])('refuses dashboard %p', async (dashboard) => {
    expect(await errorsOf(SwitchParamDto, { dashboard })).not.toHaveLength(0);
  });

  it('accepts each of the ten dashboards', async () => {
    for (const dashboard of DASHBOARD_KEYS) expect(await errorsOf(SwitchParamDto, { dashboard })).toHaveLength(0);
  });

  it.each([
    ['enabled "true"', { enabled: 'true', reason: 'a valid reason' }],
    ['enabled 1', { enabled: 1, reason: 'a valid reason' }],
    ['enabled missing', { reason: 'a valid reason' }],
    ['reason missing', { enabled: true }],
    ['reason too short', { enabled: true, reason: 'ab' }],
    ['reason only spaces around two letters', { enabled: true, reason: '   ab   ' }],
    ['reason too long', { enabled: true, reason: 'x'.repeat(501) }],
    ['reason not a string', { enabled: true, reason: 12345 }],
    ['extra field', { enabled: true, reason: 'a valid reason', dashboards: { people: true } }],
  ])('refuses a body with %s', async (_label, body) => {
    expect(await errorsOf(SetSwitchDto, body)).not.toHaveLength(0);
  });

  it('accepts and trims a valid body (3 and 500 characters)', async () => {
    expect(await errorsOf(SetSwitchDto, { enabled: false, reason: '  abc  ' })).toHaveLength(0);
    expect(await errorsOf(SetSwitchDto, { enabled: true, reason: 'y'.repeat(500) })).toHaveLength(0);
    expect(plainToInstance(SetSwitchDto, { enabled: true, reason: '  abc  ' }).reason).toBe('abc');
  });

  it('the service repeats the checks when called directly', async () => {
    const service = new InsightsSwitchesService(fakePrisma(null).prisma as any);
    await expect(service.set(SUPER, 'foo' as any, true, 'a valid reason')).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.set(SUPER, '__proto__' as any, true, 'a valid reason')).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.set(SUPER, 'people', 'true' as any, 'a valid reason')).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.set(SUPER, 'people', true, '  a ')).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.set(SUPER, 'people', true, 'z'.repeat(501))).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('insights switches: the change and its audit entry', () => {
  it('writes the setting and one audit entry in one Serializable transaction, actor from user.id', async () => {
    const { prisma, writes } = fakePrisma({ ...ALL_OFF, sales: true, legacyKey: 'kept' });
    const service = new InsightsSwitchesService(prisma as any);
    await service.set(SUPER, 'people', true, '  People rollout approved  ');

    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(prisma.$transaction.mock.calls[0][1]).toEqual({ isolationLevel: 'Serializable' });
    expect(writes.upserts).toHaveLength(1);
    const saved = writes.upserts[0];
    expect(saved.where).toEqual({ key: 'insights' });
    expect(saved.update).toEqual({ value: { ...ALL_OFF, sales: true, people: true, legacyKey: 'kept' }, updatedBy: 'u-super' });

    expect(writes.events).toHaveLength(1);
    expect(writes.events[0].data).toEqual({
      actorId: 'u-super',
      actorRoleId: 'r-super',
      entityType: 'AppSetting',
      entityId: 'insights.people',
      action: 'INSIGHTS_SWITCH_CHANGED',
      fromState: 'false',
      toState: 'true',
      beforeValue: { ...ALL_OFF, sales: true },
      afterValue: { ...ALL_OFF, sales: true, people: true },
      metadata: { dashboard: 'people', reason: 'People rollout approved', readers: ['COMPANY', 'ADMIN'] },
    });
  });

  it('takes the actor from id even when there is no sub', async () => {
    const { prisma, writes } = fakePrisma(null);
    const service = new InsightsSwitchesService(prisma as any);
    await service.set({ id: 'u-only-id', role: { name: 'SUPER_ADMIN' } }, 'sales', true, 'reason here');
    expect(writes.events[0].data.actorId).toBe('u-only-id');
    expect(writes.upserts[0].update.updatedBy).toBe('u-only-id');
  });

  it('creates the row from the all-off defaults when it does not exist', async () => {
    const { prisma, writes } = fakePrisma(null);
    const service = new InsightsSwitchesService(prisma as any);
    await service.set(SUPER, 'company', true, 'first change');
    expect(writes.upserts[0].create).toEqual({ key: 'insights', value: { ...ALL_OFF, company: true }, updatedBy: 'u-super' });
    expect(writes.events[0].data.beforeValue).toEqual(ALL_OFF);
  });

  it('a change to the value already stored writes nothing', async () => {
    const { prisma, writes } = fakePrisma({ ...ALL_OFF, tickets: true });
    const service = new InsightsSwitchesService(prisma as any);
    await service.set(SUPER, 'tickets', true, 'no change');
    await service.set(SUPER, 'leave', false, 'no change either');
    expect(writes.upserts).toHaveLength(0);
    expect(writes.events).toHaveLength(0);
  });

  it('turning off records from true to false and keeps the others', async () => {
    const { prisma, writes } = fakePrisma({ ...ALL_OFF, tickets: true, leave: true });
    const service = new InsightsSwitchesService(prisma as any);
    await service.set(SUPER, 'tickets', false, 'pause tickets');
    expect(writes.upserts[0].update.value).toEqual({ ...ALL_OFF, leave: true });
    expect(writes.events[0].data).toMatchObject({ fromState: 'true', toState: 'false', entityId: 'insights.tickets' });
  });

  it('retries a write conflict and answers 409 when the retries run out', async () => {
    const conflict = Object.assign(new Error('write conflict'), { code: 'P2034' });
    const { prisma } = fakePrisma(null);
    prisma.$transaction.mockRejectedValue(conflict);
    const service = new InsightsSwitchesService(prisma as any);
    await expect(service.set(SUPER, 'people', true, 'a valid reason')).rejects.toBeInstanceOf(ConflictException);
    expect(prisma.$transaction).toHaveBeenCalledTimes(4);
  });

  it('a conflict followed by success saves once', async () => {
    const conflict = Object.assign(new Error('write conflict'), { code: 'P2034' });
    const { prisma, tx, writes } = fakePrisma(null);
    prisma.$transaction.mockRejectedValueOnce(conflict).mockImplementation(async (fn: any) => fn(tx));
    const service = new InsightsSwitchesService(prisma as any);
    await service.set(SUPER, 'people', true, 'a valid reason');
    expect(prisma.$transaction).toHaveBeenCalledTimes(2);
    expect(writes.events).toHaveLength(1);
  });

  it('any other error is not retried and is passed on', async () => {
    const { prisma } = fakePrisma(null);
    prisma.$transaction.mockRejectedValue(new Error('boom'));
    const service = new InsightsSwitchesService(prisma as any);
    await expect(service.set(SUPER, 'people', true, 'a valid reason')).rejects.toThrow('boom');
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
  });
});

describe('insights switches: the list', () => {
  it('lists ten rows in dashboard order, all off by default, with readers and no last change', async () => {
    const { prisma } = fakePrisma(null);
    const service = new InsightsSwitchesService(prisma as any);
    const view = await service.list(SUPER);
    expect(view.canChange).toBe(true);
    expect(view.dashboards.map((d) => d.key)).toEqual(DASHBOARD_KEYS);
    expect(view.dashboards.every((d) => d.on === false && d.lastChange === null)).toBe(true);
    expect(view.dashboards.find((d) => d.key === 'sales')!.readers).toEqual(['ADMIN']);
  });

  it('shows the newest audit entry per dashboard', async () => {
    const { prisma } = fakePrisma({ people: true, sales: 'yes' });
    prisma.operationalEvent.findMany.mockResolvedValue([
      { entityId: 'insights.people', actorId: 'u-super', timestamp: new Date('2026-11-23T10:00:00Z'), metadata: { reason: 'go live' }, actor: { name: 'Synthetic Super' } },
    ]);
    const service = new InsightsSwitchesService(prisma as any);
    const view = await service.list(SUPER);
    const people = view.dashboards.find((d) => d.key === 'people')!;
    expect(people.on).toBe(true);
    expect(people.lastChange).toEqual({ at: '2026-11-23T10:00:00.000Z', byId: 'u-super', byName: 'Synthetic Super', reason: 'go live' });
    expect(view.dashboards.find((d) => d.key === 'sales')!.on).toBe(false);
  });
});
