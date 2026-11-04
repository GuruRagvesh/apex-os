import 'reflect-metadata';
import { ForbiddenException } from '@nestjs/common';
import { DataHealthService } from '../../src/modules/platform/analytics/data-health.service';

// P0-6. Counts only, HR/Admin only. The fake applies the same filter shapes the
// service sends, so bucket edges and exclusions are tested, not just wiring.

const NOW = new Date('2026-11-04T06:00:00.000Z'); // 11:30 IST, business date 2026-11-04
const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
const daysBefore = (n: number) => new Date(NOW.getTime() - n * 24 * 60 * 60 * 1000);

function matches(row: any, where: any): boolean {
  return Object.entries(where ?? {}).every(([key, cond]: [string, any]) => {
    const v = row[key];
    if (cond === null) return v === null || v === undefined;
    if (cond instanceof Date) return v instanceof Date && v.getTime() === cond.getTime();
    if (typeof cond === 'object') {
      if ('not' in cond) return cond.not === null ? v !== null && v !== undefined : v !== cond.not;
      if ('in' in cond) return cond.in.includes(v);
      if (v === null || v === undefined) return false;
      if ('gte' in cond && !(v >= cond.gte)) return false;
      if ('lt' in cond && !(v < cond.lt)) return false;
      return true;
    }
    return v === cond;
  });
}
const table = (rows: any[]) => ({
  count: jest.fn(async ({ where }: any) => rows.filter((r) => matches(r, where)).length),
  findMany: jest.fn(async ({ where }: any) => rows.filter((r) => matches(r, where))),
});

function build(actor: any, data: { days?: any[]; users?: any[]; sessions?: any[]; tickets?: any[] } = {}) {
  const prisma: any = {
    dailyAttendance: table(data.days ?? []),
    user: table(data.users ?? []),
    workSession: table(data.sessions ?? []),
    ticket: table(data.tickets ?? []),
  };
  const tva: any = {
    now: () => NOW,
    companyToday: () => '2026-11-04',
    companyDateOnly: (x: Date) => x,
  };
  const access: any = {
    hydrateUser: jest.fn(async () => actor),
    isHrOrAdmin: (u: any) => Boolean(u?.isHR) || ['ADMIN', 'SUPER_ADMIN'].includes(u?.role?.name),
  };
  return { service: new DataHealthService(prisma, tva, access), prisma, access };
}

const HR = { id: 'hr', isHR: true, role: { name: 'EMPLOYEE' } };
const ADMIN = { id: 'ad', isHR: false, role: { name: 'ADMIN' } };

describe('DataHealthService', () => {
  it.each([
    ['employee', { id: 'e', isHR: false, role: { name: 'EMPLOYEE' } }],
    ['manager', { id: 'm', isHR: false, role: { name: 'MANAGER' } }],
    ['team lead', { id: 't', isHR: false, role: { name: 'TEAM_LEAD' } }],
  ])('refuses a %s', async (_l, actor) => {
    await expect(build(actor).service.summary(actor)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('decides access from the stored account, not the token (HR flag missing from an old token)', async () => {
    const { service, access } = build(HR);
    await expect(service.summary({ id: 'hr', role: { name: 'EMPLOYEE' } })).resolves.toBeDefined();
    expect(access.hydrateUser).toHaveBeenCalled();
  });

  it('buckets review days by age on the business date, with exact edges', async () => {
    const nr = (date: string) => ({ date: d(date), evaluationState: 'NEEDS_REVIEW', locked: false });
    const { service } = build(ADMIN, {
      days: [
        nr('2026-11-04'),                     // today
        nr('2026-11-03'), nr('2026-10-28'),   // 1 and 7 days old
        nr('2026-10-27'), nr('2026-10-05'),   // 8 and 30 days old
        nr('2026-10-04'),                     // 31 days old
        { date: d('2026-11-01'), evaluationState: 'CALCULATED', locked: false },
      ],
    });
    const out = await service.summary(ADMIN);
    expect(out.attendance.needsReview).toEqual({ today: 1, days1to7: 2, days8to30: 2, olderThan30: 1, total: 6 });
  });

  it('counts unfinalized days before yesterday only (not yesterday, not locked or final)', async () => {
    const { service } = build(ADMIN, {
      days: [
        { date: d('2026-11-03'), evaluationState: 'CALCULATED', locked: false }, // yesterday: tonight's job
        { date: d('2026-11-02'), evaluationState: 'CALCULATED', locked: false },
        { date: d('2026-10-01'), evaluationState: 'CALCULATED', locked: false },
        { date: d('2026-10-01'), evaluationState: 'CALCULATED', locked: true },
        { date: d('2026-10-01'), evaluationState: 'FINALIZED', locked: true },
      ],
    });
    expect((await service.summary(HR)).attendance.unfinalizedBeforeYesterday).toBe(2);
  });

  it('counts staff-record gaps among active, non-system people', async () => {
    const { service } = build(ADMIN, {
      users: [
        { isActive: true, isSystemAccount: false, joiningDate: null, employeeId: null, teamLeadName: null, reportingManager: null },
        { isActive: true, isSystemAccount: false, joiningDate: d('2026-01-01'), employeeId: 'TE-1', teamLeadName: 'TE-9', reportingManager: null }, // TE-9 unknown
        { isActive: true, isSystemAccount: false, joiningDate: d('2026-01-01'), employeeId: 'TE-2', teamLeadName: 'TE-1', reportingManager: 'TE-1' },
        { isActive: false, isSystemAccount: false, joiningDate: null, employeeId: null, teamLeadName: null, reportingManager: null },
        { isActive: true, isSystemAccount: true, joiningDate: null, employeeId: null, teamLeadName: null, reportingManager: null },
      ],
    });
    expect((await service.summary(ADMIN)).people).toEqual({
      active: 3, missingJoiningDate: 1, missingEmployeeId: 1, noSupervisorLink: 1, unresolvedSupervisorLink: 1,
    });
  });

  it('counts stale and mislabelled sessions, and waiting reviews by age', async () => {
    const { service } = build(ADMIN, {
      sessions: [
        { date: d('2026-11-01'), logoutAt: null, status: 'WORKING' },            // open from an earlier day
        { date: d('2026-11-04'), logoutAt: null, status: 'WORKING' },            // today: fine
        { date: d('2026-10-20'), logoutAt: d('2026-10-20'), status: 'WORKING' }, // closed but labelled open
        { date: d('2026-10-20'), logoutAt: d('2026-10-20'), status: 'LOGGED_OUT' },
      ],
      tickets: [
        { status: 'REVIEW', submittedAt: daysBefore(1) },
        { status: 'REVIEW', submittedAt: daysBefore(10) },
        { status: 'REVIEW', submittedAt: daysBefore(40) },
        { status: 'DONE', submittedAt: daysBefore(40) },
      ],
    });
    const out = await service.summary(ADMIN);
    expect(out.sessions).toEqual({ openFromEarlierDays: 1, loggedOutButLabelledOpen: 1 });
    expect(out.reviews).toEqual({ waiting: 3, waitingOver7Days: 2, waitingOver30Days: 1 });
  });

  it('returns counts only: no field carries a name, id or row', async () => {
    const { service } = build(ADMIN, {
      users: [{ isActive: true, isSystemAccount: false, joiningDate: null, employeeId: 'TE-1', teamLeadName: null, reportingManager: null, name: 'Secret Person' }],
    });
    const json = JSON.stringify(await service.summary(ADMIN));
    expect(json).not.toMatch(/Secret Person|TE-1/);
  });
});
