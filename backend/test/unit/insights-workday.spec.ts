import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { TVAService } from '../../src/common/services/tva.service';
import { InsightsAvailabilityService } from '../../src/modules/platform/insights/insights-availability.service';
import { InsightsScopeService } from '../../src/modules/platform/insights/insights-scope.service';
import { WorkdayInsightsService } from '../../src/modules/platform/insights/workday/workday-insights.service';
import { WorkdayInsightsController } from '../../src/modules/platform/insights/workday/workday-insights.controller';
import {
  BREAK_LABELS,
  NOW_LABELS,
  WORKDAY_NUMBERS,
  breakLabel,
  nowStateOf,
  summarizeDay,
} from '../../src/modules/platform/insights/workday/workday.definitions';

const ist = (date: string, hhmm = '00:00') => new Date(`${date}T${hhmm}:00.000+05:30`);
const NOW = new Date('2026-11-19T06:00:00.000Z'); // Thu 19 Nov 2026 11:30 IST

const session = (over: Record<string, unknown> = {}) => ({
  status: 'LOGGED_OUT',
  startWorkAt: ist('2026-11-18', '09:00'),
  logoutAt: ist('2026-11-18', '18:00'),
  autoClosed: false,
  closureReason: 'ENDED_BY_USER',
  totalWorkMinutes: 480,
  totalBreakMinutes: 60,
  createdAt: ist('2026-11-18', '09:00'),
  breakLogs: [],
  ...over,
}) as any;
const brk = (over: Record<string, unknown> = {}) => ({
  breakType: 'LUNCH',
  source: 'MANUAL_BREAK',
  startAt: ist('2026-11-18', '13:00'),
  endAt: ist('2026-11-18', '14:00'),
  durationMinutes: 60,
  estimatedMinutes: 45,
  ...over,
});

describe('workday rules', () => {
  it('a normally ended day: stored work (with meetings) and breaks, meetings from finished meeting rows', () => {
    const s = summarizeDay([
      session({
        breakLogs: [
          brk(),
          brk({ breakType: 'MEETING', source: 'MEETING_ID_VERIFIED', durationMinutes: 30 }),
          brk({ breakType: 'MEETING', source: 'MEETING_CANCELLED', durationMinutes: 20 }),
        ],
      }),
    ])!;
    expect(s.measured).toBe(true);
    expect([s.workedMinutes, s.breakMinutes, s.meetingMinutes, s.finishedMeetingMinutes]).toEqual([480, 60, 30, 30]);
    expect(s.forgot).toBe(false);
  });

  it('two sessions in a day add up; start is the first, stop the last', () => {
    const s = summarizeDay([
      session({ logoutAt: ist('2026-11-18', '12:00'), totalWorkMinutes: 180, totalBreakMinutes: 0 }),
      session({ startWorkAt: ist('2026-11-18', '14:00'), createdAt: ist('2026-11-18', '14:00'), totalWorkMinutes: 240, totalBreakMinutes: 0 }),
    ])!;
    expect(s.workedMinutes).toBe(420);
    expect(s.started).toEqual(ist('2026-11-18', '09:00'));
    expect(s.stopped).toEqual(ist('2026-11-18', '18:00'));
  });

  it('a day closed by the system: forgot, and its totals are left out', () => {
    const s = summarizeDay([session({ status: 'AUTO_CLOSED', autoClosed: true, closureReason: 'AUTO_CLOSE', logoutAt: ist('2026-11-18', '23:59') })])!;
    expect(s.forgot).toBe(true);
    expect(s.forgotReason).toBe('AUTO_CLOSE');
    expect(s.measured).toBe(false);
    expect(s.workedMinutes).toBeNull();
    expect(s.finishedMeetingMinutes).toBe(0);
  });

  it('archived is not forgot; a system close followed by a resumed session is not forgot but still not measured', () => {
    expect(summarizeDay([session({ status: 'AUTO_CLOSED', autoClosed: true, closureReason: 'USER_ARCHIVED' })])!.forgot).toBe(false);
    const resumed = summarizeDay([
      session({ status: 'AUTO_CLOSED', autoClosed: true, closureReason: 'POLICY_AUTO_STOP', logoutAt: ist('2026-11-18', '17:00') }),
      session({ startWorkAt: ist('2026-11-18', '17:10'), createdAt: ist('2026-11-18', '17:10') }),
    ])!;
    expect(resumed.forgot).toBe(false);
    expect(resumed.measured).toBe(false);
  });

  it('an open day has no stop and no totals; a day with no start of work is not a workday', () => {
    const s = summarizeDay([session({ status: 'WORKING', logoutAt: null })])!;
    expect([s.open, s.stopped, s.workedMinutes]).toEqual([true, null, null]);
    expect(summarizeDay([session({ status: 'LOGGED_IN', startWorkAt: null, logoutAt: null })])).toBeNull();
    expect(summarizeDay([])).toBeNull();
  });

  it('right now: meeting, break, away, working, done, not started', () => {
    const open = (over: Record<string, unknown>) => session({ logoutAt: null, ...over });
    expect(nowStateOf([open({ status: 'ON_BREAK', breakLogs: [brk({ breakType: 'MEETING', endAt: null })] })])).toBe('IN_MEETING');
    expect(nowStateOf([open({ status: 'ON_BREAK', breakLogs: [brk({ endAt: null })] })])).toBe('ON_BREAK');
    expect(nowStateOf([open({ status: 'IDLE' })])).toBe('AWAY');
    expect(nowStateOf([open({ status: 'WORKING', breakLogs: [brk()] })])).toBe('WORKING');
    expect(nowStateOf([session()])).toBe('DONE');
    expect(nowStateOf([open({ status: 'LOGGED_IN', startWorkAt: null })])).toBeNull();
    // The latest session decides.
    expect(nowStateOf([session(), open({ status: 'WORKING', createdAt: ist('2026-11-18', '19:00') })])).toBe('WORKING');
  });

  it('break kinds: known labels, anything else is Other', () => {
    expect(breakLabel('LUNCH')).toBe('Lunch');
    expect(breakLabel('SOMETHING')).toBe('Other');
  });

  it('six numbers; no banned words or percent signs in their text or labels', () => {
    expect(WORKDAY_NUMBERS).toHaveLength(6);
    const text = JSON.stringify([WORKDAY_NUMBERS, NOW_LABELS, BREAK_LABELS]);
    expect(text).not.toMatch(/%|\bLWP\b|\bFY\b|\bKPI\b|\bSLA\b|regulari[sz]ation|evaluation|finali[sz]ed|NEEDS_REVIEW|\bteam\b/i);
  });
});

function build(opts: { enabled?: boolean } = {}) {
  const settings = { get: jest.fn().mockResolvedValue({ workday: opts.enabled ?? false }) };
  const processing = { mode: jest.fn().mockResolvedValue({ mode: 'OFFICIAL' }) };
  const availability = new InsightsAvailabilityService(settings as any, processing as any);
  const hierarchy = { visibleUserIds: jest.fn().mockResolvedValue({ userIds: ['e-1', 'e-2'] }) };
  const scopes = new InsightsScopeService(hierarchy as any);
  const tva = new TVAService({ get: () => undefined } as any);
  jest.spyOn(tva, 'now').mockImplementation(() => NOW);
  const where: any[] = [];
  const prisma = {
    workSession: {
      findMany: jest.fn(async (args: any) => {
        where.push(args?.where);
        return [];
      }),
      findFirst: jest.fn(async (args: any) => {
        where.push(args?.where);
        return null;
      }),
    },
  };
  const service = new WorkdayInsightsService(prisma as any, tva, scopes, availability);
  const controller = new WorkdayInsightsController(service, availability);
  return { controller, prisma, where };
}

const admin = { id: 'a-1', role: { name: 'ADMIN' }, isHR: false };
const deptAdmin = { id: 'a-2', role: { name: 'ADMIN' }, isHR: false, viewDepartmentId: 'd-1' };
const hr = { id: 'h-1', role: { name: 'EMPLOYEE' }, isHR: true };
const employee = { id: 'e-1', role: { name: 'EMPLOYEE' }, isHR: false };
const lead = { id: 'tl-1', role: { name: 'TEAM_LEAD' }, isHR: false };
const manager = { id: 'm-1', role: { name: 'MANAGER' }, isHR: false };

describe('workday overview: switch, roles and scope', () => {
  it('answers 404 while the workday switch is off, for every role', async () => {
    const { controller, prisma } = build();
    for (const user of [admin, hr, lead, manager, employee]) {
      await expect(controller.overview(user, {})).rejects.toBeInstanceOf(NotFoundException);
    }
    expect(prisma.workSession.findMany).not.toHaveBeenCalled();
  });

  it('an employee gets 403 when it is on', async () => {
    const { controller, prisma } = build({ enabled: true });
    await expect(controller.overview(employee, {})).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.workSession.findMany).not.toHaveBeenCalled();
  });

  it('team lead and manager: only their people', async () => {
    for (const user of [lead, manager]) {
      const { controller, where } = build({ enabled: true });
      const result = await controller.overview(user, {});
      expect(result.audience.kind).toBe('TEAM');
      expect(where.length).toBeGreaterThan(0);
      for (const w of where) expect(w.AND[0]).toEqual({ userId: { in: ['e-1', 'e-2'] } });
    }
  });

  it('HR and admin: every non-system person; a top-bar department narrows it', async () => {
    for (const user of [hr, admin]) {
      const { controller, where } = build({ enabled: true });
      const result = await controller.overview(user, {});
      expect(result.audience.kind).toBe('COMPANY');
      for (const w of where) expect(w.AND[0]).toEqual({ user: { isSystemAccount: false } });
    }
    const { controller, where } = build({ enabled: true });
    await controller.overview(deptAdmin, {});
    for (const w of where) {
      expect(w.AND[0].user.isSystemAccount).toBe(false);
      expect(w.AND[0].user.OR).toEqual(expect.arrayContaining([{ departmentId: 'd-1' }]));
    }
  });

  it('refuses a future date; an earlier day uses that day and leaves right-now numbers as "—"', async () => {
    const { controller } = build({ enabled: true });
    await expect(controller.overview(admin, { date: '2026-11-20' })).rejects.toThrow('future');
    const { data } = await controller.overview(admin, { date: '2026-11-04' });
    expect(data!.isToday).toBe(false);
    expect(data!.day).toBe('2026-11-04');
    expect(data!.now).toBeNull();
    expect(data!.numbers.workingNow).toBeNull();
    expect(data!.numbers.onBreakNow).toBeNull();
    expect(data!.week).toEqual({ from: '2026-11-02', to: '2026-11-08' });
  });

  it('with nothing stored: zero counts, "—" averages, yesterday as the full day, days ahead empty', async () => {
    const { controller } = build({ enabled: true });
    const { data } = await controller.overview(admin, {});
    expect(data!.day).toBe('2026-11-18');
    expect(data!.numbers).toEqual({
      workingNow: 0,
      onBreakNow: 0,
      workedAverage: { minutes: null, people: 0, leftOut: 0 },
      breakAverage: { minutes: null, people: 0 },
      forgotThisWeek: 0,
      meetingMinutesThisWeek: 0,
    });
    expect(data!.weekDays).toHaveLength(7);
    expect(data!.weekDays[3]).toEqual({ date: '2026-11-19', people: 0, workMinutes: null, meetingMinutes: null, breakMinutes: null, leftOut: 0 });
    expect(data!.weekDays[4].people).toBeNull();
    expect(data!.startStop).toEqual({ buckets: [], stopsLeftOut: 0 });
  });
});
