/**
 * Feature switches (HR Management rollout): unit checks, no database.
 *
 *  - every handler carries JwtAuthGuard + RolesGuard and @Roles(SUPER_ADMIN)
 *    only; RolesGuard on that metadata refuses every other role, HR flag or not;
 *  - the service refuses the same users itself, before any database access;
 *  - reading: nothing stored, or anything but literal `true`, is OFF;
 *  - the DTOs refuse unknown switches, a non-boolean `enabled`, a missing,
 *    short or long reason, and extra fields;
 *  - the audit entry: actor from user.id, entity, action, from/to, before and
 *    after maps, reason; a no-op writes nothing; other switches and unknown
 *    stored keys are kept;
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
import { FEATURE_FLAGS } from '../../src/modules/platform/feature-flags/feature-flags.definitions';
import { FeatureFlagsController } from '../../src/modules/platform/feature-flags/feature-flags.controller';
import { FeatureFlagsService } from '../../src/modules/platform/feature-flags/feature-flags.service';
import { FeatureFlagParamDto, SetFeatureFlagDto } from '../../src/modules/platform/feature-flags/feature-flags.dto';

const SUPER = { id: 'u-super', role: { id: 'r-super', name: 'SUPER_ADMIN' }, isHR: false };
const REFUSED_ROLES = ['ADMIN', 'EMPLOYEE', 'INTERN', 'TEAM_LEAD', 'MANAGER'];
const REFUSED_USERS = REFUSED_ROLES.flatMap((name) => [false, true].map((isHR) => ({ id: `u-${name}-${isHR}`, role: { name }, isHR })));
const ALL_OFF = Object.fromEntries(FEATURE_FLAGS.map((k) => [k, false]));
const HR = 'analytics.hrManagement';
const PEOPLE = 'analytics.hrManagement.people';

function fakePrisma(stored: unknown) {
  const writes = { upserts: [] as any[], events: [] as any[] };
  const row = () => (stored === null ? null : { key: 'feature_flags', value: stored });
  const tx = {
    appSetting: {
      findUnique: jest.fn(async () => row()),
      upsert: jest.fn(async (args: any) => { writes.upserts.push(args); return { value: args.update.value }; }),
    },
    operationalEvent: { create: jest.fn(async (args: any) => { writes.events.push(args); return args.data; }) },
  };
  const prisma = {
    $transaction: jest.fn(async (fn: any, _opts: any) => fn(tx)),
    appSetting: { findUnique: jest.fn(async () => row()) },
    operationalEvent: { findMany: jest.fn(async () => [] as any[]) },
  };
  return { prisma, tx, writes };
}

const noDatabase = new Proxy({}, { get: () => { throw new Error('unexpected database access'); } });

describe('feature switches: definitions', () => {
  it('are exactly the approved switches (HR 4 Dec, Work and Productivity and Team 9 Dec 2026)', () => {
    expect([...FEATURE_FLAGS]).toEqual([
      'analytics.hrManagement',
      'analytics.hrManagement.people',
      'analytics.hrManagement.attendance',
      'analytics.hrManagement.assets',
      'selfService.myAssets',
      'analytics.workProductivity',
      'analytics.workProductivity.tickets',
      'analytics.workProductivity.workday',
      'analytics.workProductivity.productivity',
      'analytics.team',
    ]);
  });
});

describe('feature switches: route guards', () => {
  const handlers = ['list', 'set'] as const;

  it('the controller is behind JwtAuthGuard then RolesGuard', () => {
    const guards = Reflect.getMetadata(GUARDS_METADATA, FeatureFlagsController) ?? [];
    expect(guards).toEqual(expect.arrayContaining([JwtAuthGuard, RolesGuard]));
    expect(guards.indexOf(JwtAuthGuard)).toBeLessThan(guards.indexOf(RolesGuard));
  });

  it('every handler carries @Roles(SUPER_ADMIN) and nothing else', () => {
    const proto = FeatureFlagsController.prototype as any;
    const methods = Object.getOwnPropertyNames(proto).filter((n) => n !== 'constructor' && typeof proto[n] === 'function');
    expect(methods.sort()).toEqual([...handlers].sort());
    for (const name of methods) expect(Reflect.getMetadata(ROLES_KEY, proto[name])).toEqual(['SUPER_ADMIN']);
  });

  it('RolesGuard lets only SUPER_ADMIN through (HR flag or not)', () => {
    const guard = new RolesGuard(new Reflector());
    const ctx = (user: any, handler: any): ExecutionContext => ({
      switchToHttp: () => ({ getRequest: () => ({ user }) }),
      getHandler: () => handler,
      getClass: () => FeatureFlagsController,
    }) as unknown as ExecutionContext;
    for (const name of handlers) {
      const handler = (FeatureFlagsController.prototype as any)[name];
      expect(guard.canActivate(ctx(SUPER, handler))).toBe(true);
      for (const user of REFUSED_USERS) expect(guard.canActivate(ctx(user, handler))).toBe(false);
      expect(guard.canActivate(ctx(undefined, handler))).toBe(false);
    }
  });
});

describe('feature switches: reading', () => {
  it('nothing stored means every switch is off', async () => {
    const service = new FeatureFlagsService(fakePrisma(null).prisma as any);
    expect(await service.getAll()).toEqual(ALL_OFF);
    expect(await service.isOn(HR)).toBe(false);
  });

  it('only a literal true is on; strings, 1 and junk rows are off', async () => {
    const service = new FeatureFlagsService(fakePrisma({ [HR]: true, [PEOPLE]: 'true', 'selfService.myAssets': 1 }).prisma as any);
    const flags = await service.getAll();
    expect(flags[HR]).toBe(true);
    expect(flags[PEOPLE]).toBe(false);
    expect(flags['selfService.myAssets']).toBe(false);
    for (const junk of [[true], 'on', 42, true]) {
      expect(await new FeatureFlagsService(fakePrisma(junk).prisma as any).getAll()).toEqual(ALL_OFF);
    }
  });

  it('an unknown name is never on', async () => {
    const service = new FeatureFlagsService(fakePrisma({ nope: true }).prisma as any);
    expect(await service.isOn('nope' as any)).toBe(false);
  });
});

describe('feature switches: the service checks the role itself', () => {
  const service = new FeatureFlagsService(noDatabase as any);

  it.each(REFUSED_USERS.map((u) => [`${u.role.name}${u.isHR ? ' + HR' : ''}`, u]))('refuses %s on list and set before any database access', async (_label, user) => {
    await expect(service.list(user)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.set(user, HR, true, 'a valid reason')).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('refuses no user, a role string, and a Super Admin without an id', async () => {
    await expect(service.list(undefined)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.set({ id: 'x', role: 'SUPER_ADMIN' }, HR, true, 'a valid reason')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.set({ sub: 'u', role: { name: 'SUPER_ADMIN' } }, HR, true, 'a valid reason')).rejects.toBeInstanceOf(ForbiddenException);
  });
});

describe('feature switches: validation', () => {
  const opts = { whitelist: true, forbidNonWhitelisted: true };
  const errorsOf = async (cls: any, plain: unknown) => validate(plainToInstance(cls, plain) as object, opts);

  it.each(['foo', '__proto__', 'constructor', 'analytics', 'analytics.hrmanagement', ''])('refuses switch %p', async (flag) => {
    expect(await errorsOf(FeatureFlagParamDto, { flag })).not.toHaveLength(0);
  });

  it('accepts each of the five switches', async () => {
    for (const flag of FEATURE_FLAGS) expect(await errorsOf(FeatureFlagParamDto, { flag })).toHaveLength(0);
  });

  it.each([
    ['enabled "true"', { enabled: 'true', reason: 'a valid reason' }],
    ['enabled missing', { reason: 'a valid reason' }],
    ['reason missing', { enabled: true }],
    ['reason too short', { enabled: true, reason: '   ab   ' }],
    ['reason too long', { enabled: true, reason: 'x'.repeat(501) }],
    ['extra field', { enabled: true, reason: 'a valid reason', other: 1 }],
  ])('refuses a body with %s', async (_label, body) => {
    expect(await errorsOf(SetFeatureFlagDto, body)).not.toHaveLength(0);
  });

  it('accepts and trims a valid body', async () => {
    expect(await errorsOf(SetFeatureFlagDto, { enabled: false, reason: '  abc  ' })).toHaveLength(0);
    expect(plainToInstance(SetFeatureFlagDto, { enabled: true, reason: '  abc  ' }).reason).toBe('abc');
  });

  it('the service repeats the checks when called directly', async () => {
    const service = new FeatureFlagsService(fakePrisma(null).prisma as any);
    await expect(service.set(SUPER, 'foo' as any, true, 'a valid reason')).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.set(SUPER, '__proto__' as any, true, 'a valid reason')).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.set(SUPER, HR, 'true' as any, 'a valid reason')).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.set(SUPER, HR, true, '  a ')).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('feature switches: the change and its audit entry', () => {
  it('writes the setting and one audit entry in one Serializable transaction', async () => {
    const { prisma, writes } = fakePrisma({ ...ALL_OFF, [PEOPLE]: true, legacyKey: 'kept' });
    const service = new FeatureFlagsService(prisma as any);
    await service.set(SUPER, HR, true, '  HR Management pilot  ');

    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(prisma.$transaction.mock.calls[0][1]).toEqual({ isolationLevel: 'Serializable' });
    expect(writes.upserts[0].where).toEqual({ key: 'feature_flags' });
    expect(writes.upserts[0].update).toEqual({ value: { ...ALL_OFF, [PEOPLE]: true, [HR]: true, legacyKey: 'kept' }, updatedBy: 'u-super' });
    expect(writes.events).toHaveLength(1);
    expect(writes.events[0].data).toEqual({
      actorId: 'u-super',
      actorRoleId: 'r-super',
      entityType: 'AppSetting',
      entityId: `feature_flags.${HR}`,
      action: 'FEATURE_FLAG_CHANGED',
      fromState: 'false',
      toState: 'true',
      beforeValue: { ...ALL_OFF, [PEOPLE]: true },
      afterValue: { ...ALL_OFF, [PEOPLE]: true, [HR]: true },
      metadata: { flag: HR, reason: 'HR Management pilot' },
    });
  });

  it('creates the row from all-off when none exists', async () => {
    const { prisma, writes } = fakePrisma(null);
    await new FeatureFlagsService(prisma as any).set(SUPER, PEOPLE, true, 'first change');
    expect(writes.upserts[0].create).toEqual({ key: 'feature_flags', value: { ...ALL_OFF, [PEOPLE]: true }, updatedBy: 'u-super' });
  });

  it('setting the value already stored writes nothing', async () => {
    const { prisma, writes } = fakePrisma({ [HR]: true });
    const service = new FeatureFlagsService(prisma as any);
    await service.set(SUPER, HR, true, 'no change');
    await service.set(SUPER, PEOPLE, false, 'no change either');
    expect(writes.upserts).toHaveLength(0);
    expect(writes.events).toHaveLength(0);
  });

  it('retries a write conflict, then answers 409', async () => {
    const { prisma } = fakePrisma(null);
    prisma.$transaction.mockRejectedValue(Object.assign(new Error('conflict'), { code: 'P2034' }));
    await expect(new FeatureFlagsService(prisma as any).set(SUPER, HR, true, 'a valid reason')).rejects.toBeInstanceOf(ConflictException);
    expect(prisma.$transaction).toHaveBeenCalledTimes(4);
  });

  it('any other error is passed on without a retry', async () => {
    const { prisma } = fakePrisma(null);
    prisma.$transaction.mockRejectedValue(new Error('boom'));
    await expect(new FeatureFlagsService(prisma as any).set(SUPER, HR, true, 'a valid reason')).rejects.toThrow('boom');
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
  });
});

describe('feature switches: the Super Admin list', () => {
  it('lists the five switches in order, off, with no last change', async () => {
    const view = await new FeatureFlagsService(fakePrisma(null).prisma as any).list(SUPER);
    expect(view.flags.map((f) => f.key)).toEqual([...FEATURE_FLAGS]);
    expect(view.flags.every((f) => f.on === false && f.lastChange === null)).toBe(true);
  });

  it('shows the newest audit entry per switch', async () => {
    const { prisma } = fakePrisma({ [HR]: true });
    prisma.operationalEvent.findMany.mockResolvedValue([
      { entityId: `feature_flags.${HR}`, actorId: 'u-super', timestamp: new Date('2026-12-04T10:00:00Z'), metadata: { reason: 'pilot' }, actor: { name: 'Synthetic Super' } },
    ]);
    const view = await new FeatureFlagsService(prisma as any).list(SUPER);
    const hr = view.flags.find((f) => f.key === HR)!;
    expect(hr.on).toBe(true);
    expect(hr.lastChange).toEqual({ at: '2026-12-04T10:00:00.000Z', byId: 'u-super', byName: 'Synthetic Super', reason: 'pilot' });
  });
});
