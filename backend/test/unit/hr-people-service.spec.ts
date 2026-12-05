/**
 * HR Management -> People endpoint: access per role, filters reach the
 * server, CSV is HR and admins only, and nothing is written. No database.
 */
import 'reflect-metadata';
import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { HrScopeService } from '../../src/modules/platform/hr-analytics/hr-scope.service';
import { HrAccessService } from '../../src/modules/platform/hr-analytics/hr-access.service';
import { HrPeopleService } from '../../src/modules/platform/hr-analytics/people/hr-people.service';
import { PeopleCsvQueryDto, PeopleQueryDto } from '../../src/modules/platform/hr-analytics/people/hr-people.dto';

const ON = {
  'analytics.hrManagement': true,
  'analytics.hrManagement.people': true,
  'analytics.hrManagement.attendance': false,
  'analytics.hrManagement.assets': false,
  'selfService.myAssets': false,
};
const user = (name: string, extra: Record<string, unknown> = {}) => ({ id: `u-${name.toLowerCase()}`, role: { name }, isHR: false, ...extra });
const HR = user('EMPLOYEE', { isHR: true });
const ADMIN = user('ADMIN');
const MANAGER = user('MANAGER');
const EMPLOYEE = user('EMPLOYEE');
const INTERN = user('INTERN');

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
const ROW = (id: string, start: string) => ({
  id,
  name: `Person ${id}`,
  isActive: true,
  employmentType: 'Full-time',
  gender: null,
  dateOfBirth: null,
  joiningDate: d(start),
  lastWorkingDate: null,
  employmentState: 'ACTIVE',
  scheduledActivationOn: null,
  role: { name: 'EMPLOYEE' },
  department: { id: 'd1', name: 'Dept One' },
  employmentPeriods: [{ startDate: d(start), endDate: null, probationStatus: null }],
});

function build(flags = ON, team: string[] = ['a']) {
  const prisma = {
    user: { findMany: jest.fn(async () => [ROW('a', '2025-01-01'), ROW('b', '2026-07-01')]) },
    exitCase: { findMany: jest.fn(async () => []) },
  };
  const tva = {
    companyToday: () => '2026-12-04',
    financialYearBounds: () => ({ start: d('2026-04-01') }),
    financialYearStartMonth: () => 4,
    now: () => new Date('2026-12-04T06:00:00Z'),
  };
  const scope = new HrScopeService({ visibleUserIds: jest.fn(async () => ({ userIds: team })) } as any);
  const access = new HrAccessService({ getAll: jest.fn(async () => flags) } as any, scope, prisma as any);
  return { prisma, service: new HrPeopleService(prisma as any, tva as any, access, scope) };
}

describe('People endpoint: who may read it', () => {
  it('switched off: 404 for everyone, nothing read', async () => {
    const { service, prisma } = build({ ...ON, 'analytics.hrManagement.people': false });
    for (const v of [HR, ADMIN, MANAGER, EMPLOYEE]) await expect(service.people(v)).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.user.findMany).not.toHaveBeenCalled();
  });

  it('employees and interns: 403, nothing read', async () => {
    const { service, prisma } = build();
    for (const v of [EMPLOYEE, INTERN]) await expect(service.people(v)).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.user.findMany).not.toHaveBeenCalled();
  });

  it('HR and admins: the company (no id list), Testing and system accounts filtered on the server', async () => {
    for (const v of [HR, ADMIN]) {
      const { service, prisma } = build();
      const data = await service.people(v);
      expect(data.scope).toBe('COMPANY');
      expect(data.canExportCsv).toBe(true);
      const where = (prisma.user.findMany.mock.calls[0] as any)[0].where;
      expect(JSON.stringify(where)).toContain('"isSystemAccount":false');
      expect(JSON.stringify(where)).toContain('Testing');
      expect(JSON.stringify(where)).not.toContain('"id":{"in"');
    }
  });

  it('a manager: only their team, and no CSV', async () => {
    const { service, prisma } = build(ON, ['a']);
    const data = await service.people(MANAGER);
    expect(data.scope).toBe('TEAM');
    expect(data.canExportCsv).toBe(false);
    const where = (prisma.user.findMany.mock.calls[0] as any)[0].where;
    expect(where.AND).toEqual(expect.arrayContaining([{ id: { in: ['a'] } }]));
    expect((prisma.exitCase.findMany.mock.calls[0] as any)[0].where.user).toEqual(where);
    await expect(service.csv(MANAGER)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('only reads (findMany), never writes', async () => {
    const { service, prisma } = build();
    await service.people(HR);
    await service.csv(HR, { list: 'everyone' });
    expect(Object.keys(prisma.user)).toEqual(['findMany']);
    expect(Object.keys(prisma.exitCase)).toEqual(['findMany']);
  });
});

describe('People endpoint: dates and filters', () => {
  it('no dates: this financial year so far', async () => {
    const data = await build().service.people(HR);
    expect(data.range).toMatchObject({ fromMonth: '2026-04', toMonth: '2026-12', until: '2026-12-04' });
  });

  it('refuses a future end, a reversed range and more than ten years', async () => {
    const { service } = build();
    await expect(service.people(HR, { to: '2027-01' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.people(HR, { from: '2026-10', to: '2026-09' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.people(HR, { from: '2016-01', to: '2026-12' })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('department and type are applied on the server', async () => {
    const { service } = build();
    expect((await service.people(HR, { departmentId: 'other' })).kpis.headcount).toBe(0);
    expect((await service.people(HR, { type: 'FULL_TIME' })).kpis.headcount).toBe(2);
    expect((await service.people(HR, { type: 'INTERN' })).kpis.headcount).toBe(0);
  });

  it('the query DTO refuses bad values and extra fields', async () => {
    const errorsOf = async (cls: any, plain: unknown) => validate(plainToInstance(cls, plain) as object, { whitelist: true, forbidNonWhitelisted: true });
    expect(await errorsOf(PeopleQueryDto, { from: '2026-13' })).not.toHaveLength(0);
    expect(await errorsOf(PeopleQueryDto, { type: 'CONTRACT' })).not.toHaveLength(0);
    expect(await errorsOf(PeopleQueryDto, { departmentId: "x' OR 1=1" })).not.toHaveLength(0);
    expect(await errorsOf(PeopleQueryDto, { search: 'x'.repeat(101) })).not.toHaveLength(0);
    expect(await errorsOf(PeopleQueryDto, { personId: 'a' })).not.toHaveLength(0);
    expect(await errorsOf(PeopleCsvQueryDto, { list: 'all' })).not.toHaveLength(0);
    expect(await errorsOf(PeopleCsvQueryDto, { from: '2026-04', to: '2026-12', departmentId: 'none', type: 'OTHER', search: ' asha ', list: 'everyone' })).toHaveLength(0);
  });
});

describe('People CSV', () => {
  it('HR gets every row of the chosen list, with a dated file name', async () => {
    const { service } = build();
    const out = await service.csv(HR, { list: 'everyone' });
    expect(out.filename).toBe('people-everyone-2026-04-to-2026-12.csv');
    expect(out.body.split('\r\n').filter(Boolean)).toHaveLength(3);
    const moving = await service.csv(HR, {});
    expect(moving.filename).toBe('people-joined-left-leaving-2026-04-to-2026-12.csv');
    expect(moving.body).toContain('Person b');
    expect(moving.body).not.toContain('Person a');
  });
});
