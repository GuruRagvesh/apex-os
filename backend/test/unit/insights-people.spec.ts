import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { TVAService } from '../../src/common/services/tva.service';
import { InsightsAvailabilityService } from '../../src/modules/platform/insights/insights-availability.service';
import { InsightsScopeService } from '../../src/modules/platform/insights/insights-scope.service';
import { PeopleInsightsService } from '../../src/modules/platform/insights/people/people-insights.service';
import { PeopleInsightsController } from '../../src/modules/platform/insights/people/people-insights.controller';
import {
  FINAL_PAY_WORDS,
  PEOPLE_NUMBERS,
  STEP_WORDS,
  NO_PROBATION_END_NOTE,
  finalPayState,
  isExitNotFinished,
  isServingNotice,
  joinedBetween,
  leftBetween,
  otherChecks,
  spansOf,
  countsOn,
  isSignInOffNoEnd,
  stepState,
  worksOn,
} from '../../src/modules/platform/insights/people/people.definitions';

const NOW = new Date('2026-11-19T06:00:00.000Z'); // Thu 19 Nov 2026 11:30 IST
const d = (date: string) => new Date(`${date}T00:00:00.000Z`);
const person = (over: Record<string, unknown> = {}) => ({ joiningDate: null, lastWorkingDate: null, employmentPeriods: [], ...over }) as any;

describe('people rules: who works here', () => {
  it('uses employment periods first; an open period ends on a later-set last working day', () => {
    expect(spansOf(person({ employmentPeriods: [{ startDate: d('2025-01-10'), endDate: null }] }))).toEqual([{ start: '2025-01-10', end: null }]);
    expect(spansOf(person({ lastWorkingDate: d('2026-11-05'), employmentPeriods: [{ startDate: d('2025-01-10'), endDate: null }] }))).toEqual([{ start: '2025-01-10', end: '2026-11-05' }]);
    // An old last working day from before this period does not end it.
    expect(spansOf(person({ lastWorkingDate: d('2024-03-31'), employmentPeriods: [{ startDate: d('2025-01-10'), endDate: null }] }))).toEqual([{ start: '2025-01-10', end: null }]);
    // Profile dates are ignored when periods exist.
    expect(spansOf(person({ joiningDate: d('2020-01-01'), employmentPeriods: [{ startDate: d('2025-01-10'), endDate: d('2025-06-30') }] }))).toEqual([{ start: '2025-01-10', end: '2025-06-30' }]);
  });

  it('no period: joining date to last working date; neither: left out (null)', () => {
    expect(spansOf(person({ joiningDate: d('2024-04-01') }))).toEqual([{ start: '2024-04-01', end: null }]);
    expect(spansOf(person({ joiningDate: d('2024-04-01'), lastWorkingDate: d('2026-10-31') }))).toEqual([{ start: '2024-04-01', end: '2026-10-31' }]);
    expect(spansOf(person({}))).toBeNull();
    expect(spansOf(person({ lastWorkingDate: d('2026-10-31') }))).toBeNull();
  });

  it('a rehire the day after the old period ended is one span; a real gap is two', () => {
    const touching = spansOf(person({ employmentPeriods: [{ startDate: d('2026-07-01'), endDate: null }, { startDate: d('2024-01-01'), endDate: d('2026-06-30') }] }))!;
    expect(touching).toEqual([{ start: '2024-01-01', end: null }]);
    expect(joinedBetween(touching, '2026-07-01', '2026-07-31')).toBe(0);
    expect(leftBetween(touching, '2026-06-01', '2026-06-30')).toBe(0);
    const gap = spansOf(person({ employmentPeriods: [{ startDate: d('2024-01-01'), endDate: d('2026-03-31') }, { startDate: d('2026-08-01'), endDate: null }] }))!;
    expect(gap).toHaveLength(2);
    expect(worksOn(gap, '2026-05-01')).toBe(false);
    expect(worksOn(gap, '2026-03-31')).toBe(true);
    expect(worksOn(gap, '2026-08-01')).toBe(true);
    expect(joinedBetween(gap, '2026-08-01', '2026-08-31')).toBe(1);
    expect(leftBetween(gap, '2026-03-01', '2026-03-31')).toBe(1);
  });
});

describe('people rules: sign-in off with no end date', () => {
  it('not active with an open span: left out and counted aside; active or with a real end: counted', () => {
    const open = spansOf(person({ employmentPeriods: [{ startDate: d('2024-02-01'), endDate: null }] }))!;
    expect(isSignInOffNoEnd(false, open, '2026-11-19')).toBe(true);
    expect(countsOn(false, open, '2026-11-19')).toBe(false);
    // Also left out of past month ends: when they stopped cannot be told.
    expect(countsOn(false, open, '2026-04-30')).toBe(false);
    expect(countsOn(true, open, '2026-11-19')).toBe(true);
    // A future start is neither working nor counted aside.
    const ahead = spansOf(person({ employmentPeriods: [{ startDate: d('2026-12-01'), endDate: null }] }))!;
    expect(isSignInOffNoEnd(false, ahead, '2026-11-19')).toBe(false);
    // Not active with a profile last working day: counted up to that day, gone after it.
    const ended = spansOf(person({ lastWorkingDate: d('2026-08-20'), employmentPeriods: [{ startDate: d('2024-06-01'), endDate: null }] }))!;
    expect(countsOn(false, ended, '2026-07-31')).toBe(true);
    expect(countsOn(false, ended, '2026-08-20')).toBe(true);
    expect(countsOn(false, ended, '2026-08-31')).toBe(false);
    expect(isSignInOffNoEnd(false, ended, '2026-08-31')).toBe(false);
  });
});

describe('people rules: exits', () => {
  const exit = (over: Record<string, unknown> = {}) => ({ state: 'NOTICE_RUNNING', lastWorkingDay: d('2026-11-30'), clearanceItems: [], settlement: { state: 'NOT_STARTED' }, ...over }) as any;

  it('serving notice: open case, last working day today or later', () => {
    expect(isServingNotice(exit(), '2026-11-19')).toBe(true);
    expect(isServingNotice(exit({ lastWorkingDay: d('2026-11-19') }), '2026-11-19')).toBe(true);
    expect(isServingNotice(exit({ lastWorkingDay: d('2026-11-18') }), '2026-11-19')).toBe(false);
    expect(isServingNotice(exit({ state: 'WITHDRAWN' }), '2026-11-19')).toBe(false);
  });

  it('exit not finished: last day passed, clearance or final pay open; withdrawn and completed never', () => {
    const past = { lastWorkingDay: d('2026-11-10'), state: 'CLEARANCE_IN_PROGRESS' };
    expect(isExitNotFinished(exit(past), '2026-11-19')).toBe(true);
    const settled = [{ category: 'HANDOVER', status: 'DONE' }, { category: 'ASSETS', status: 'WAIVED' }];
    expect(isExitNotFinished(exit({ ...past, state: 'CLEARED', clearanceItems: settled, settlement: { state: 'READY_FOR_RELEASE' } }), '2026-11-19')).toBe(true);
    expect(isExitNotFinished(exit({ ...past, state: 'CLEARED', clearanceItems: settled, settlement: { state: 'RELEASED' } }), '2026-11-19')).toBe(false);
    expect(isExitNotFinished(exit({ ...past, state: 'COMPLETED' }), '2026-11-19')).toBe(false);
    expect(isExitNotFinished(exit({ ...past, state: 'WITHDRAWN' }), '2026-11-19')).toBe(false);
    // Last day is today: still serving notice, not an unfinished exit.
    expect(isExitNotFinished(exit({ ...past, lastWorkingDay: d('2026-11-19') }), '2026-11-19')).toBe(false);
  });

  it('steps: handover covers handover and knowledge transfer; cancelled items are ignored', () => {
    const items = [
      { category: 'HANDOVER', status: 'DONE' },
      { category: 'KNOWLEDGE_TRANSFER', status: 'IN_PROGRESS' },
      { category: 'ASSETS', status: 'NOT_APPLICABLE' },
      { category: 'DOCUMENTS', status: 'PENDING' },
      { category: 'FINANCIAL', status: 'DONE' },
      { category: 'ACCESS_SHUTDOWN', status: 'CANCELLED' },
    ];
    expect(stepState(items, ['HANDOVER', 'KNOWLEDGE_TRANSFER'])).toBe('OPEN');
    expect(stepState(items, ['ASSETS'])).toBe('DONE');
    expect(stepState([], ['ASSETS'])).toBe('NONE');
    expect(otherChecks(items)).toEqual({ done: 1, of: 2 });
    expect(finalPayState(null)).toBe('NONE');
    expect(finalPayState({ state: 'ON_HOLD_REVIEW_REQUIRED' })).toBe('ON_HOLD');
  });

  it('six numbers; no banned words or percent signs in any text sent to the page', () => {
    expect(PEOPLE_NUMBERS).toHaveLength(6);
    const text = JSON.stringify([PEOPLE_NUMBERS, STEP_WORDS, FINAL_PAY_WORDS, NO_PROBATION_END_NOTE]);
    expect(text).not.toMatch(/%|\bLWP\b|\bFY\b|\bKPI\b|\bSLA\b|regulari[sz]ation|evaluation|finali[sz]ed|NEEDS_REVIEW|\bteam\b|salary|F&F/i);
  });
});

function build(opts: { enabled?: boolean } = {}) {
  const settings = { get: jest.fn().mockResolvedValue({ people: opts.enabled ?? false }) };
  const processing = { mode: jest.fn().mockResolvedValue({ mode: 'SHADOW' }) };
  const availability = new InsightsAvailabilityService(settings as any, processing as any);
  const hierarchy = { visibleUserIds: jest.fn().mockResolvedValue({ userIds: ['e-1', 'e-2'] }) };
  const scopes = new InsightsScopeService(hierarchy as any);
  const tva = new TVAService({ get: () => undefined } as any);
  jest.spyOn(tva, 'now').mockImplementation(() => NOW);
  const where: Record<string, any[]> = {};
  const model = (name: string) => ({
    findMany: jest.fn(async (args: any) => {
      (where[name] ??= []).push(args?.where);
      return [];
    }),
  });
  const prisma = { user: model('user'), exitCase: model('exitCase'), departmentTransfer: model('departmentTransfer'), department: model('department') };
  const service = new PeopleInsightsService(prisma as any, tva, scopes, availability);
  const controller = new PeopleInsightsController(service, availability);
  return { controller, prisma, where };
}

const admin = { id: 'a-1', role: { name: 'ADMIN' }, isHR: false };
const deptAdmin = { id: 'a-2', role: { name: 'ADMIN' }, isHR: false, viewDepartmentId: 'd-1' };
const hr = { id: 'h-1', role: { name: 'EMPLOYEE' }, isHR: true };
const employee = { id: 'e-1', role: { name: 'EMPLOYEE' }, isHR: false };
const lead = { id: 'tl-1', role: { name: 'TEAM_LEAD' }, isHR: false };
const manager = { id: 'm-1', role: { name: 'MANAGER' }, isHR: false };

describe('people overview: switch, roles and scope', () => {
  it('answers 404 while the people switch is off, for every role', async () => {
    const { controller, prisma } = build();
    for (const user of [admin, hr, lead, manager, employee]) {
      await expect(controller.overview(user, {})).rejects.toBeInstanceOf(NotFoundException);
    }
    expect(prisma.user.findMany).not.toHaveBeenCalled();
  });

  it('employees, team leads and managers get 403 when it is on; nothing is read', async () => {
    const { controller, prisma } = build({ enabled: true });
    for (const user of [employee, lead, manager]) {
      await expect(controller.overview(user, {})).rejects.toBeInstanceOf(ForbiddenException);
    }
    expect(prisma.user.findMany).not.toHaveBeenCalled();
  });

  it('HR and admin: every non-system person, whatever the attendance processing mode', async () => {
    for (const user of [hr, admin]) {
      const { controller, where } = build({ enabled: true });
      const result = await controller.overview(user, {});
      expect(result.audience).toEqual({ kind: 'COMPANY', departmentId: null, currentReportsOnly: false });
      expect(result.data).not.toBeNull();
      expect(where.user[0]).toEqual({ isSystemAccount: false });
      expect(where.exitCase[0].user).toEqual({ isSystemAccount: false });
      expect(where.departmentTransfer[0].user).toEqual({ isSystemAccount: false });
    }
  });

  it('admin with a top-bar department: that department\'s people, its managers and the admin', async () => {
    const { controller, where } = build({ enabled: true });
    const result = await controller.overview(deptAdmin, {});
    expect(result.audience.departmentId).toBe('d-1');
    expect(where.user[0]).toEqual({ isSystemAccount: false, OR: [{ departmentId: 'd-1' }, { managedDepts: { some: { departmentId: 'd-1' } } }, { id: 'a-2' }] });
    expect(where.exitCase[0].user).toEqual(where.user[0]);
  });

  it('refuses a future date; an earlier day keeps the counts and leaves what is true right now as "—"', async () => {
    const { controller, prisma } = build({ enabled: true });
    await expect(controller.overview(admin, { date: '2026-11-20' })).rejects.toThrow('future');
    const { data } = await controller.overview(admin, { date: '2026-08-10' });
    expect(data!.isToday).toBe(false);
    expect(data!.numbers).toEqual({ worksHere: 0, joinedThisMonth: 0, leftThisMonth: 0, servingNotice: null, onProbation: null, exitsNotFinished: null });
    expect(data!.departments).toBeNull();
    expect(data!.coming).toBeNull();
    expect(data!.exits).toBeNull();
    expect(data!.staffKinds).toBeNull();
    expect(data!.month).toEqual({ from: '2026-08-01', to: '2026-08-31' });
    // Months after the chosen day are still ahead.
    expect(data!.months.find((m) => m.month === '2026-09')).toEqual({ month: '2026-09', countedOn: null, people: null, joined: null, left: null });
    expect(prisma.exitCase.findMany).not.toHaveBeenCalled();
  });

  it('with nothing stored: 0 counts, twelve months April to March, months ahead are null', async () => {
    const { controller } = build({ enabled: true });
    const { data } = await controller.overview(admin, {});
    expect(data!.numbers).toEqual({ worksHere: 0, joinedThisMonth: 0, leftThisMonth: 0, servingNotice: 0, onProbation: 0, exitsNotFinished: 0 });
    expect(data!.year).toEqual({ label: '2026-2027', from: '2026-04-01', to: '2027-03-31' });
    expect(data!.months.map((m) => m.month)).toEqual(['2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12', '2027-01', '2027-02', '2027-03']);
    expect(data!.months[6]).toEqual({ month: '2026-10', countedOn: '2026-10-31', people: 0, joined: 0, left: 0 });
    expect(data!.months[7]).toEqual({ month: '2026-11', countedOn: '2026-11-19', people: 0, joined: 0, left: 0 });
    expect(data!.months[8].people).toBeNull();
    expect(data!.probationEnding).toBeNull();
    expect(data!.coming).toEqual({ from: '2026-11-19', to: '2026-12-19', rows: [] });
  });
});
