import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { TVAService } from '../../src/common/services/tva.service';
import { InsightsAvailabilityService } from '../../src/modules/platform/insights/insights-availability.service';
import { InsightsScopeService } from '../../src/modules/platform/insights/insights-scope.service';
import { mayRead } from '../../src/modules/platform/insights/insights-dashboards';
import { CompanyInsightsService } from '../../src/modules/platform/insights/company/company-insights.service';
import { CompanyInsightsController } from '../../src/modules/platform/insights/company/company-insights.controller';
import {
  COMPANY_NUMBERS,
  NOT_OFFICIAL_NOTE,
  SOURCE_FAILED_NOTE,
  SWITCHED_OFF_NOTE,
  departmentRows,
  leaveShare,
  mondayOf,
  ticketWeeks,
} from '../../src/modules/platform/insights/company/company.definitions';

const NOW = new Date('2026-11-19T06:00:00.000Z'); // Thu 19 Nov 2026 11:30 IST
const A = { id: 'd-a', name: 'Alpha' };
const B = { id: 'd-b', name: 'Beta' };
const NONE = { id: null, name: null };
const NAMES = ['Zara Synthetic', 'Arjun Synthetic', 'Meera Synthetic', 'Owner Synthetic'];

describe('company today rules', () => {
  it('six numbers; no banned words or percent signs in any text sent to the page', () => {
    expect(COMPANY_NUMBERS).toHaveLength(6);
    const text = JSON.stringify([COMPANY_NUMBERS, NOT_OFFICIAL_NOTE, SOURCE_FAILED_NOTE, SWITCHED_OFF_NOTE]);
    expect(text).not.toMatch(/%|\bLWP\b|\bFY\b|\bKPI\b|\bSLA\b|regulari[sz]ation|evaluation|finali[sz]ed|NEEDS_REVIEW|\bteam\b|salary|\btop\b|worst|rank|score/i);
  });

  it('reporting weeks start on Monday', () => {
    expect(mondayOf('2026-11-19')).toBe('2026-11-16');
    expect(mondayOf('2026-11-16')).toBe('2026-11-16');
    expect(mondayOf('2026-11-22')).toBe('2026-11-16');
    expect(mondayOf('2026-11-23')).toBe('2026-11-23');
  });

  it('days are added up by week; a week missing days is left out; this week counts up to today', () => {
    // 14 days ending Thu 19 Nov: Fri 6 Nov .. Thu 19 Nov.
    const flow = Array.from({ length: 14 }, (_, i) => {
      const date = new Date(Date.UTC(2026, 10, 6 + i)).toISOString().slice(0, 10);
      return { date, created: 1, finished: i % 2 };
    });
    const weeks = ticketWeeks(flow, '2026-11-19');
    // Week of 2 Nov has only Fri-Sun in the list: left out.
    expect(weeks.map((w) => w.from)).toEqual(['2026-11-09', '2026-11-16']);
    // 9-15 Nov = i 3..9: created 7; finished at odd i (3,5,7,9) = 4.
    expect(weeks[0]).toEqual({ from: '2026-11-09', to: '2026-11-15', created: 7, finished: 4, soFar: false });
    // 16-19 Nov = i 10..13: created 4; finished at 11, 13 = 2.
    expect(weeks[1]).toEqual({ from: '2026-11-16', to: '2026-11-22', created: 4, finished: 2, soFar: true });
    expect(ticketWeeks([], '2026-11-19')).toEqual([]);
  });

  it('half-day leave counts half', () => {
    expect(leaveShare('FULL')).toBe(1);
    expect(leaveShare('HALF')).toBe(0.5);
    expect(leaveShare(null)).toBe(0);
    expect(leaveShare(undefined)).toBe(0);
  });

  it('one row per department, A to Z, no department last; null column = source not read, 0 = nothing there', () => {
    const rows = departmentRows({
      attendance: [{ ...B, in: 2, expected: 3 }, { ...NONE, in: 0, expected: 1 }],
      leave: [{ department: A, today: 0.5 }, { department: A, today: 1 }, { department: B, today: 0 }],
      overdue: [{ department: B }, { department: B }, { department: A }],
      missing: null,
    });
    expect(rows).toEqual([
      { ...A, inToday: 0, expectedToday: 0, onLeave: 1.5, overdueTickets: 1, missingDetails: null },
      { ...B, inToday: 2, expectedToday: 3, onLeave: 0, overdueTickets: 2, missingDetails: null },
      { ...NONE, inToday: 0, expectedToday: 1, onLeave: 0, overdueTickets: 0, missingDetails: null },
    ]);
  });
});

// ── Service, with stand-in source services ──────────────────────────────────

const envelope = (data: unknown, official = true) => ({
  processing: { mode: official ? 'OFFICIAL' : 'SHADOW', official },
  audience: { kind: 'COMPANY', departmentId: null, currentReportsOnly: false },
  generatedAt: NOW.toISOString(),
  data,
});

function todayData() {
  return {
    date: '2026-11-19',
    asOf: '11:00',
    numbers: { in: { value: 3, of: 5 }, late: 1, leave: 1, notIn: 1, needOk: 0, workedYesterday: { minutes: 480, people: 2 } },
    whereNow: { in: 2, inLate: 1, leave: 1, notIn: 1, toCheck: 0, expected: 5 },
    arrivals: { buckets: [], startTime: null },
    departments: [{ ...A, in: 2, expected: 3 }, { ...B, in: 1, expected: 2 }],
    week: [],
    people: [{ userId: 'u-1', name: NAMES[0], department: A, state: 'IN', forgotPunchOut: false, cameIn: '09:00', left: null, workedMinutes: null }],
    waiting: { fixRequests: 0, forgotPunchOut: 0, outsideOffice: 0, noShift: 0 },
  };
}

const ALL_ON = { company: true, attendance: true, leave: true, tickets: true, projects: true, people: true, dataHealth: true };

function build(opts: { official?: boolean; fail?: string[]; viewer?: any; leaveOk?: boolean; switches?: Record<string, boolean> } = {}) {
  const official = opts.official ?? true;
  const fail = new Set(opts.fail ?? []);
  const tva = new TVAService({ get: () => undefined } as any);
  jest.spyOn(tva, 'now').mockImplementation(() => new Date(NOW));
  const scopes = new InsightsScopeService({ visibleUserIds: async () => ({ userIds: [] }) } as any);
  const availability = new InsightsAvailabilityService(
    { get: async () => opts.switches ?? ALL_ON } as any,
    { mode: async () => ({ mode: official ? 'OFFICIAL' : 'SHADOW' }) } as any,
  );
  const source = (key: string, data: () => unknown, gated = false) => async () => {
    if (fail.has(key)) throw new Error(`${key} broke`);
    return envelope(gated && !official ? null : data(), official);
  };
  const attendance = {
    today: jest.fn(source('attendance', todayData, true)),
    month: jest.fn(source('attendanceMonth', () => ({ numbers: { usualDay: { value: 4, of: 5 } } }), true)),
  };
  const leave = {
    overview: jest.fn(source('leave', () => ({
      date: '2026-11-19',
      week: { from: '2026-11-16', to: '2026-11-22' },
      numbers: { onLeaveToday: 1.5 },
      whoIsOff: {
        days: [],
        people: [
          // Thursday is index 3.
          { userId: 'u-2', name: NAMES[1], department: A, days: [null, null, null, 'FULL', null, null, null] },
          { userId: 'u-3', name: NAMES[2], department: B, days: [null, null, null, 'HALF', 'FULL', null, null] },
          { userId: 'u-4', name: NAMES[3], department: B, days: ['FULL', null, null, null, null, null, null] },
        ],
      },
    }))),
  };
  const tickets = {
    overview: jest.fn(source('tickets', () => ({
      date: '2026-11-19',
      numbers: { overdue: 2 },
      flow: [{ date: '2026-11-16', created: 2, finished: 1 }, { date: '2026-11-17', created: 0, finished: 0 }, { date: '2026-11-18', created: 1, finished: 3 }, { date: '2026-11-19', created: 1, finished: 0 }],
      overdue: [
        { id: 't1', code: 'TCK-1', title: 'x', owner: { id: 'u-1', name: NAMES[3] }, department: B, dueAt: NOW.toISOString(), overdueMinutes: 5 },
        { id: 't2', code: 'TCK-2', title: 'y', owner: null, department: NONE, dueAt: NOW.toISOString(), overdueMinutes: 1 },
      ],
    }))),
  };
  const projects = {
    overview: jest.fn(source('projects', () => ({
      numbers: { running: 4, onTrack: 3, behind: 1 },
      notRunning: { onHold: 1, notStartedYet: 2 },
      members: [{ id: 'p1', code: 'PRJ-1', name: 'P', people: [{ id: 'u-1', name: NAMES[0], role: 'MEMBER' }] }],
    }))),
  };
  const people = { overview: jest.fn(source('people', () => ({ numbers: { joinedThisMonth: 2, leftThisMonth: 1 }, coming: { rows: [{ name: NAMES[1] }] } }))) };
  const dataHealth = {
    overview: jest.fn(source('dataHealth', () => ({
      numbers: { peopleMissing: 1, daysToCheck: official ? 4 : null, requestsWaiting: 6 },
      daysToCheckNote: official ? null : 'Attendance processing is not switched on.',
      waiting: { buckets: { today: 1, oneToThree: 2, fourToSeven: 0, overAWeek: 3 }, undated: 1 },
      people: [{ userId: 'u-1', name: NAMES[0], department: A, missing: ['SHIFT'] }],
    }))),
  };
  const service = new CompanyInsightsService(tva, scopes, availability, attendance as any, leave as any, tickets as any, projects as any, people as any, dataHealth as any, {} as any);
  return { service, availability, attendance, leave, tickets, projects, people, dataHealth };
}

const ADMIN = { id: 'u-adm', role: { name: 'ADMIN' }, departmentId: null };
const HR = { id: 'u-hr', role: { name: 'EMPLOYEE' }, isHR: true };
const EMP = { id: 'u-emp', role: { name: 'EMPLOYEE' } };
const LEAD = { id: 'u-lead', role: { name: 'TEAM_LEAD' } };

describe('company today service', () => {
  it('puts the six numbers together from the sources, unchanged', async () => {
    const { service } = build();
    const res = await service.overview(ADMIN);
    expect(res.audience).toEqual({ kind: 'COMPANY', departmentId: null, currentReportsOnly: false });
    expect(res.data!.numbers).toEqual({
      inToday: { value: 3, of: 5 },
      onLeaveToday: 1.5,
      ticketsOverdue: 2,
      projectsBehind: 1,
      joinedThisMonth: 2,
      leftThisMonth: 1,
      waitingForDecision: 6,
    });
    expect(res.data!.todayStates).toEqual({ in: 2, inLate: 1, leave: 1, notIn: 1, toCheck: 0, expected: 5 });
    expect(res.data!.usualDay).toEqual({ value: 4, of: 5 });
    expect(res.data!.projects).toEqual({ running: 4, onTrack: 3, behind: 1, onHold: 1, notStartedYet: 2 });
    expect(res.data!.waiting).toEqual({ buckets: { today: 1, oneToThree: 2, fourToSeven: 0, overAWeek: 3 }, undated: 1 });
    expect(res.data!.trust).toEqual({ peopleMissing: 1, daysToCheck: 4, daysToCheckNote: null });
    expect(res.data!.ticketWeeks).toEqual([{ from: '2026-11-16', to: '2026-11-22', created: 4, finished: 4, soFar: true }]);
    expect(res.data!.attendanceNote).toBeNull();
    expect(res.data!.asOf).toBe(NOW.toISOString());
  });

  it('departments: in of expected, leave today (half counts half), overdue by ticket department, missing details', async () => {
    const { service } = build();
    const res = await service.overview(ADMIN);
    expect(res.data!.departments).toEqual([
      // Alpha: 2 of 3 in; on leave u-2 FULL = 1; no overdue; 1 missing.
      { ...A, inToday: 2, expectedToday: 3, onLeave: 1, overdueTickets: 0, missingDetails: 1 },
      // Beta: 1 of 2; u-3 HALF today = 0.5 (u-4 off Monday only); 1 overdue.
      { ...B, inToday: 1, expectedToday: 2, onLeave: 0.5, overdueTickets: 1, missingDetails: 0 },
      // The unowned ticket with no department.
      { ...NONE, inToday: 0, expectedToday: 0, onLeave: 0, overdueTickets: 1, missingDetails: 0 },
    ]);
  });

  it('never sends a person name or id, though the sources hold them', async () => {
    const { service } = build();
    const text = JSON.stringify(await service.overview(ADMIN));
    for (const name of NAMES) expect(text).not.toContain(name);
    expect(text).not.toMatch(/"u-[0-9]"/);
    expect(text).not.toMatch(/"(name|userId)":"(?!Alpha|Beta)[^"]+"/);
  });

  it('attendance not official: attendance numbers null with one sentence; other sources still shown', async () => {
    const { service } = build({ official: false });
    const res = await service.overview(ADMIN);
    expect(res.data!.numbers.inToday).toEqual({ value: null, of: null });
    expect(res.data!.attendanceNote).toBe(NOT_OFFICIAL_NOTE);
    expect(res.data!.todayStates).toBeNull();
    expect(res.data!.usualDay).toBeNull();
    expect(res.data!.sources.attendance).toBe('PROCESSING_OFF');
    expect(res.data!.numbers.onLeaveToday).toBe(1.5);
    expect(res.data!.numbers.ticketsOverdue).toBe(2);
    expect(res.data!.trust!.daysToCheck).toBeNull();
    // Attendance column null, the others still there.
    expect(res.data!.departments![0]).toEqual({ ...A, inToday: null, expectedToday: null, onLeave: 1, overdueTickets: 0, missingDetails: 1 });
  });

  it('a failed source blanks only its own numbers', async () => {
    const { service } = build({ fail: ['tickets', 'people'] });
    const res = await service.overview(ADMIN);
    expect(res.data!.sources.tickets).toBe('FAILED');
    expect(res.data!.sources.people).toBe('FAILED');
    expect(res.data!.numbers.ticketsOverdue).toBeNull();
    expect(res.data!.numbers.joinedThisMonth).toBeNull();
    expect(res.data!.numbers.leftThisMonth).toBeNull();
    expect(res.data!.ticketWeeks).toBeNull();
    expect(res.data!.numbers.inToday).toEqual({ value: 3, of: 5 });
    expect(res.data!.numbers.waitingForDecision).toBe(6);
    expect(res.data!.departments!.every((d) => d.overdueTickets === null)).toBe(true);
  });

  it('every source failing still answers, all null', async () => {
    const { service } = build({ fail: ['attendance', 'attendanceMonth', 'leave', 'tickets', 'projects', 'people', 'dataHealth'] });
    const res = await service.overview(ADMIN);
    expect(Object.values(res.data!.numbers).every((v) => v === null || (typeof v === 'object' && (v as any).value === null))).toBe(true);
    expect(res.data!.departments).toBeNull();
    expect(res.data!.asOf).toBeNull();
  });

  it('calls each source once with the same viewer (top-bar department included)', async () => {
    const s = build();
    const viewer = { ...ADMIN, viewDepartmentId: 'd-b' };
    await s.service.overview(viewer);
    for (const fn of [s.attendance.today, s.attendance.month, s.leave.overview, s.tickets.overview, s.projects.overview, s.people.overview, s.dataHealth.overview]) {
      expect(fn).toHaveBeenCalledTimes(1);
      expect((fn.mock.calls[0] as unknown[])[0]).toBe(viewer);
    }
  });

  it('admins only: HR, team leads and employees are refused', async () => {
    const { service } = build();
    await expect(service.overview(HR)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.overview(EMP)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.overview({ ...LEAD })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.overview({ id: 'u-sa', role: 'SUPER_ADMIN' })).resolves.toBeDefined();
  });
});

describe('company today respects each source dashboard switch', () => {
  const sourceFns = (s: ReturnType<typeof build>) => ({
    attendance: [s.attendance.today, s.attendance.month],
    leave: [s.leave.overview],
    tickets: [s.tickets.overview],
    projects: [s.projects.overview],
    people: [s.people.overview],
    dataHealth: [s.dataHealth.overview],
  });

  it('only company on: all six numbers null with "Not switched on yet", and no source service is called', async () => {
    const s = build({ switches: { company: true } });
    const res = await s.service.overview(ADMIN);
    expect(res.data!.numbers).toEqual({
      inToday: { value: null, of: null },
      onLeaveToday: null,
      ticketsOverdue: null,
      projectsBehind: null,
      joinedThisMonth: null,
      leftThisMonth: null,
      waitingForDecision: null,
    });
    expect(Object.values(res.data!.sources).every((v) => v === 'SWITCHED_OFF')).toBe(true);
    expect(Object.values(res.data!.sourceNotes).every((v) => v === SWITCHED_OFF_NOTE)).toBe(true);
    for (const fn of Object.values(sourceFns(s)).flat()) expect(fn).not.toHaveBeenCalled();
    expect(res.data!.todayStates).toBeNull();
    expect(res.data!.usualDay).toBeNull();
    expect(res.data!.departments).toBeNull();
    expect(res.data!.waiting).toBeNull();
    expect(res.data!.ticketWeeks).toBeNull();
    expect(res.data!.projects).toBeNull();
    expect(res.data!.trust).toBeNull();
    expect(res.data!.attendanceNote).toBeNull();
    expect(res.data!.asOf).toBeNull();
  });

  it('company + attendance on: only the attendance number and attendance parts are filled', async () => {
    const s = build({ switches: { company: true, attendance: true } });
    const res = await s.service.overview(ADMIN);
    // "3 of 5 people are in today".
    expect(res.data!.numbers).toEqual({
      inToday: { value: 3, of: 5 },
      onLeaveToday: null,
      ticketsOverdue: null,
      projectsBehind: null,
      joinedThisMonth: null,
      leftThisMonth: null,
      waitingForDecision: null,
    });
    expect(res.data!.sources).toEqual({
      attendance: 'OK', attendanceMonth: 'OK', leave: 'SWITCHED_OFF', tickets: 'SWITCHED_OFF', projects: 'SWITCHED_OFF', people: 'SWITCHED_OFF', dataHealth: 'SWITCHED_OFF',
    });
    expect(res.data!.sourceNotes.attendance).toBeNull();
    expect(res.data!.sourceNotes.leave).toBe(SWITCHED_OFF_NOTE);
    expect(res.data!.todayStates).toEqual({ in: 2, inLate: 1, leave: 1, notIn: 1, toCheck: 0, expected: 5 });
    expect(res.data!.usualDay).toEqual({ value: 4, of: 5 });
    // Only the attendance column is filled.
    expect(res.data!.departments).toEqual([
      { ...A, inToday: 2, expectedToday: 3, onLeave: null, overdueTickets: null, missingDetails: null },
      { ...B, inToday: 1, expectedToday: 2, onLeave: null, overdueTickets: null, missingDetails: null },
    ]);
    expect(res.data!.waiting).toBeNull();
    expect(res.data!.ticketWeeks).toBeNull();
    expect(res.data!.projects).toBeNull();
    expect(res.data!.trust).toBeNull();
    const fns = sourceFns(s);
    for (const fn of fns.attendance) expect(fn).toHaveBeenCalledTimes(1);
    for (const fn of [...fns.leave, ...fns.tickets, ...fns.projects, ...fns.people, ...fns.dataHealth]) expect(fn).not.toHaveBeenCalled();
  });

  it('company + tickets on: only the tickets number, the ticket weeks and the overdue column are filled', async () => {
    const s = build({ switches: { company: true, tickets: true } });
    const res = await s.service.overview(ADMIN);
    expect(res.data!.numbers).toEqual({
      inToday: { value: null, of: null },
      onLeaveToday: null,
      ticketsOverdue: 2,
      projectsBehind: null,
      joinedThisMonth: null,
      leftThisMonth: null,
      waitingForDecision: null,
    });
    expect(res.data!.ticketWeeks).toEqual([{ from: '2026-11-16', to: '2026-11-22', created: 4, finished: 4, soFar: true }]);
    expect(res.data!.departments).toEqual([
      { ...B, inToday: null, expectedToday: null, onLeave: null, overdueTickets: 1, missingDetails: null },
      { ...NONE, inToday: null, expectedToday: null, onLeave: null, overdueTickets: 1, missingDetails: null },
    ]);
    expect(res.data!.todayStates).toBeNull();
    expect(res.data!.usualDay).toBeNull();
    expect(res.data!.waiting).toBeNull();
    expect(res.data!.projects).toBeNull();
    expect(res.data!.trust).toBeNull();
    expect(res.data!.sourceNotes.tickets).toBeNull();
    expect(res.data!.sourceNotes.attendance).toBe(SWITCHED_OFF_NOTE);
    const fns = sourceFns(s);
    expect(s.tickets.overview).toHaveBeenCalledTimes(1);
    for (const fn of [...fns.attendance, ...fns.leave, ...fns.projects, ...fns.people, ...fns.dataHealth]) expect(fn).not.toHaveBeenCalled();
  });

  it('a switched-off source with processing off still says "Not switched on yet", not the processing sentence', async () => {
    const s = build({ official: false, switches: { company: true, leave: true } });
    const res = await s.service.overview(ADMIN);
    expect(res.data!.sources.attendance).toBe('SWITCHED_OFF');
    expect(res.data!.attendanceNote).toBeNull();
    expect(res.data!.sourceNotes.attendance).toBe(SWITCHED_OFF_NOTE);
    expect(res.data!.numbers.onLeaveToday).toBe(1.5);
  });
});

describe('company today controller', () => {
  it('404 while the switch is off, 403 for HR, answers admins', async () => {
    expect(mayRead(ADMIN, 'company')).toBe(true);
    expect(mayRead({ role: 'SUPER_ADMIN' }, 'company')).toBe(true);
    expect(mayRead(HR, 'company')).toBe(false);
    expect(mayRead(LEAD, 'company')).toBe(false);

    const { service } = build();
    const off = new InsightsAvailabilityService({ get: async () => ({}) } as any, { mode: async () => ({ mode: 'OFFICIAL' }) } as any);
    await expect(new CompanyInsightsController(service, off).overview(ADMIN)).rejects.toBeInstanceOf(NotFoundException);
    // Other dashboards' switches on, company off: still 404.
    const othersOn = new InsightsAvailabilityService({ get: async () => ({ attendance: true, leave: true }) } as any, { mode: async () => ({ mode: 'OFFICIAL' }) } as any);
    await expect(new CompanyInsightsController(service, othersOn).overview(ADMIN)).rejects.toBeInstanceOf(NotFoundException);
    const on = new InsightsAvailabilityService({ get: async () => ({ company: true }) } as any, { mode: async () => ({ mode: 'OFFICIAL' }) } as any);
    await expect(new CompanyInsightsController(service, on).overview(HR)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(new CompanyInsightsController(service, on).overview(ADMIN)).resolves.toHaveProperty('data');
  });
});
