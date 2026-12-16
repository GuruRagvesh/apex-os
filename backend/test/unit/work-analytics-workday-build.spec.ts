/**
 * Work and Productivity -> Workday: the pure numbers, on hand-worked made-up
 * rows. No database, no clock. Times are UTC; "today" is 2026-11-20.
 */
import {
  AUTO_CLOSED_PAGE_SIZE,
  PERSON_AUTO_CLOSED_LEVEL,
  WorkdayNumbers,
  type BuildInput,
  type BuildPerson,
  type BuildSession,
} from '../../src/modules/platform/work-analytics/workday/workday-analytics.build';
import { autoCloseHow, sessionWorkMinutes, workdayLiveState, workdayStartBucket } from '../../src/modules/platform/work-analytics/work-analytics.definitions';

const NOW = new Date('2026-11-20T12:00:00.000Z');
const at = (date: string, hhmm: string) => new Date(`${date}T${hhmm}:00.000Z`);

let n = 0;
function session(userId: string, date: string, start: string | null, end: string | null, extra: Partial<BuildSession> = {}): BuildSession {
  n += 1;
  const startWorkAt = start ? at(date, start) : null;
  const logoutAt = end ? at(date, end) : null;
  return {
    id: `s${n}`,
    userId,
    date,
    status: logoutAt ? 'LOGGED_OUT' : 'WORKING',
    startWorkAt,
    logoutAt,
    autoClosed: false,
    closureReason: null,
    totalWorkMinutes: 0,
    totalBreakMinutes: 0,
    createdAt: startWorkAt ?? at(date, '00:00'),
    breakLogs: [],
    ...extra,
  };
}
const brk = (type: string, start: Date, end: Date | null, minutes: number | null, source: string | null = null) => ({
  breakType: type,
  source,
  startAt: start,
  endAt: end,
  durationMinutes: minutes,
  estimatedMinutes: null,
});

const person = (id: string, department: string | null = 'Alpha', extra: Partial<BuildPerson> = {}): BuildPerson => ({ id, name: `Person ${id}`, department, isTeamLead: false, isActive: true, ...extra });

function numbers(over: Partial<BuildInput>): WorkdayNumbers {
  return new WorkdayNumbers({
    now: NOW,
    today: '2026-11-20',
    months: ['2026-10', '2026-11'],
    lastSix: ['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11'],
    currentMonth: '2026-11',
    minuteOfDay: (d) => d.getUTCHours() * 60 + d.getUTCMinutes(),
    people: [person('a')],
    sessions: [],
    ...over,
  });
}

describe('Workday numbers: one person-day adds every session', () => {
  it('two sessions of one day: one workday, minutes added, meeting inside work, breaks and calls apart', () => {
    const s1 = session('a', '2026-11-10', '09:00', '13:00', {
      totalWorkMinutes: 210,
      breakLogs: [brk('LUNCH', at('2026-11-10', '12:00'), at('2026-11-10', '12:30'), 30), brk('MEETING', at('2026-11-10', '10:00'), at('2026-11-10', '10:45'), 45)],
    });
    const s2 = session('a', '2026-11-10', '14:00', '18:00', { totalWorkMinutes: 240, breakLogs: [brk('CALL', at('2026-11-10', '15:00'), at('2026-11-10', '15:15'), 15)] });
    const k = numbers({ sessions: [s1, s2] }).kpis();
    expect(k.workdaysRecorded).toEqual({ state: 'available', count: 1, sessions: 2 });
    expect(k.workdayHours).toMatchObject({ hours: 7.5, people: 1 });
    expect(k.meetingHours.hours).toBe(0.8); // 45 min
    expect(k.meetingHours.share.value).toBeCloseTo(10); // 45 / 450
    expect(k.breakHours).toMatchObject({ hours: 0.8, minutesPerWorkday: 45 }); // 30 + a 15-minute call
    expect(k.averageWorkday).toMatchObject({ minutes: 450, workdays: 1 });
  });

  it('a cancelled meeting is work: neither meeting nor break', () => {
    const s = session('a', '2026-11-10', '09:00', '17:00', {
      totalWorkMinutes: 480,
      breakLogs: [brk('MEETING', at('2026-11-10', '10:00'), at('2026-11-10', '11:00'), 60, 'MEETING_CANCELLED')],
    });
    const k = numbers({ sessions: [s] }).kpis();
    expect(k.meetingHours.hours).toBe(0);
    expect(k.breakHours.hours).toBe(0);
  });
});

describe('Workday numbers: open sessions use the stored formula up to now', () => {
  it('an open meeting is work (not subtracted); an open break or call is subtracted; live states', () => {
    // 09:00 to 12:00 now = 180 minutes. A closed 20-minute break before.
    const closed = brk('BREAK', at('2026-11-20', '09:30'), at('2026-11-20', '09:50'), 20);
    const inMeeting = session('a', '2026-11-20', '09:00', null, { breakLogs: [closed, brk('MEETING', at('2026-11-20', '11:00'), null, null)] });
    const onBreak = session('b', '2026-11-20', '09:00', null, { status: 'ON_BREAK', breakLogs: [closed, brk('BREAK', at('2026-11-20', '11:00'), null, null)] });
    const onCall = session('c', '2026-11-20', '09:00', null, { status: 'ON_BREAK', breakLogs: [brk('CALL', at('2026-11-20', '11:30'), null, null)] });
    const idle = session('d', '2026-11-20', '09:00', null, { status: 'IDLE' });
    expect(sessionWorkMinutes(inMeeting, NOW)).toBe(160);
    expect(sessionWorkMinutes(onBreak, NOW)).toBe(100);
    expect(sessionWorkMinutes(onCall, NOW)).toBe(150);
    const nb = numbers({
      people: ['a', 'b', 'c', 'd', 'e'].map((id) => person(id)),
      sessions: [inMeeting, onBreak, onCall, idle, session('e', '2026-11-20', '08:00', '09:00', { totalWorkMinutes: 60 })],
    });
    const k = nb.kpis();
    expect(k.meetingHours.hours).toBe(1); // the open meeting, 60 min so far
    expect(k.breakHours.hours).toBe(2.2); // 20 + 20 + 60 + 30 = 130 min
    expect(k.activeNow).toEqual({ state: 'available', total: 4, working: 0, inMeeting: 1, onBreakOrCall: 2, idle: 1 });
    expect(['a', 'b', 'c', 'd', 'e', 'x'].map((id) => nb.nowOf(id))).toEqual(['IN_MEETING', 'ON_BREAK', 'ON_CALL', 'IDLE', 'LOGGED_OUT', null]);
    expect(workdayLiveState([])).toBeNull();
  });
});

describe('Workday numbers: auto-closed workdays are kept apart', () => {
  it('counted in workdays recorded, left out of hours and the average, hours shown on their own card', () => {
    const auto = session('a', '2026-11-11', '09:00', '23:59', { status: 'AUTO_CLOSED', autoClosed: true, closureReason: 'AUTO_CLOSE', totalWorkMinutes: 899 });
    const inactive = session('a', '2026-11-12', '09:00', '12:00', { closureReason: 'AUTO_LOGOUT_INACTIVE', totalWorkMinutes: 180 });
    const normal = session('a', '2026-11-13', '09:00', '17:00', { totalWorkMinutes: 480, breakLogs: [brk('MEETING', at('2026-11-13', '10:00'), at('2026-11-13', '11:00'), 60)] });
    const nb = numbers({ sessions: [auto, inactive, normal] });
    const k = nb.kpis();
    expect(k.workdaysRecorded.count).toBe(3);
    expect(k.workdayHours.hours).toBe(8);
    expect(k.averageWorkday).toMatchObject({ minutes: 480, workdays: 1 });
    expect(k.autoClosed).toMatchObject({ workdays: 2, hours: 18 }); // 899 + 180 = 1079 min
    expect(k.autoClosed.share.value).toBeCloseTo(66.67, 1);
    expect(nb.autoClosedRows().map((r) => [r.day, r.how, r.minutes])).toEqual([
      ['2026-11-12', 'inactivityLogout', 180],
      ['2026-11-11', 'midnightClose', 899],
    ]);
    const c = nb.charts();
    expect(c.hoursByMonth[1]).toEqual({ month: '2026-11', hours: 8, autoClosedHours: 18, reviewHours: null, partial: true });
    expect(c.timeSplit[1]).toMatchObject({ workOutsideMeetings: 7, meetings: 1, breaksAndCalls: 0 });
    expect(c.endedByMonth[1]).toMatchObject({ endedByPerson: 1, autoClosed: 2, needsReview: 0, stillOpenToday: 0 });
    expect(k.workdayHours.keptApartHours).toBe(18); // auto-closed only here
    expect(autoCloseHow('POLICY_AUTO_STOP')).toBe('companyStopTime');
  });
});

describe('Workday numbers: needs review (live, any date)', () => {
  it('the card equals the list and its parts add up, even when one day has two problems (owner, 15 Dec)', () => {
    // One person-day both over 16 hours and holding a session that ends before it starts: two list rows.
    const long = session('a', '2026-11-04', '05:00', '22:30', { totalWorkMinutes: 1000 });
    const backwards = session('a', '2026-11-04', '23:10', '23:05', { totalWorkMinutes: 0 });
    const open = session('a', '2026-11-17', '09:00', null);
    const nb = numbers({ sessions: [long, backwards, open] });
    const k = nb.kpis().needsReviewNow;
    const rows = nb.needsReview();
    expect(rows).toHaveLength(3);
    expect(k.total).toBe(rows.length);
    expect(k.openFromEarlierDay + k.over16Hours + k.endBeforeStart).toBe(k.total);
    expect(k).toEqual({ state: 'available', total: 3, openFromEarlierDay: 1, over16Hours: 1, endBeforeStart: 1 });
  });

  it('open from an earlier day, over 16 hours, end before start; an open earlier day is listed once', () => {
    const long = session('a', '2025-03-05', '06:00', '23:00', { totalWorkMinutes: 961 }); // outside the dates: still listed
    const backwards = session('a', '2026-11-06', '09:32', '08:55', { totalWorkMinutes: 0 });
    const open = session('a', '2026-11-18', '09:41', null); // open for over two days: listed once, as open
    const today = session('a', '2026-11-20', '09:00', null); // open today: not for review
    const nb = numbers({ sessions: [long, backwards, open, today] });
    expect(nb.kpis().needsReviewNow).toEqual({ state: 'available', total: 3, openFromEarlierDay: 1, over16Hours: 1, endBeforeStart: 1 });
    const rows = nb.needsReview();
    expect(rows.map((r) => [r.kind, r.day])).toEqual([
      ['openFromEarlierDay', '2026-11-18'],
      ['over16Hours', '2025-03-05'],
      ['endBeforeStart', '2026-11-06'],
    ]);
    expect(rows[0].minutes).toBe(0); // never its live minutes: the stored 0 until it is closed
    expect(rows[2].endedAt).toBe(at('2026-11-06', '08:55').toISOString());
    expect(nb.people()[0].reasons).toEqual(['workday still open', 'over 16 hours', 'end before start']);
  });

  it('needs-review and auto-closed rows say whether the person is a team lead (the design labels every person cell)', () => {
    const lead = person('l', 'Alpha', { isTeamLead: true });
    const nb = numbers({
      people: [person('a'), lead],
      sessions: [
        session('l', '2026-11-05', '06:00', '23:00', { totalWorkMinutes: 961 }),
        session('a', '2026-11-06', '06:00', '23:00', { totalWorkMinutes: 961 }),
        session('l', '2026-11-10', '09:00', '18:00', { autoClosed: true, closureReason: 'MIDNIGHT_AUTO_CLOSE', totalWorkMinutes: 480 }),
      ],
    });
    expect(nb.needsReview().map((r) => [r.userId, r.isTeamLead])).toEqual([['a', false], ['l', true]]);
    expect(nb.autoClosedRows().map((r) => [r.userId, r.isTeamLead])).toEqual([['l', true]]);
  });

  it('exactly 960 minutes is not over 16 hours', () => {
    const k = numbers({ sessions: [session('a', '2026-11-05', '06:00', '22:00', { totalWorkMinutes: 960 })] }).kpis();
    expect(k.needsReviewNow.total).toBe(0);
  });
});

describe('Workday numbers: NEEDS_REVIEW workdays are kept apart from the hours (owner, 11 Dec 2026)', () => {
  const normal = () => session('a', '2026-11-13', '09:00', '17:00', { totalWorkMinutes: 480 });

  it('a session still open from an earlier day adds 0 to Workday hours, and is still a workday recorded', () => {
    const open = session('a', '2026-11-18', '09:41', null, { breakLogs: [brk('MEETING', at('2026-11-18', '10:00'), null, null)] });
    const nb = numbers({ sessions: [normal(), open] });
    const k = nb.kpis();
    expect(k.workdayHours.hours).toBe(8);
    expect(k.meetingHours.hours).toBe(0);
    expect(k.averageWorkday).toMatchObject({ minutes: 480, workdays: 1 });
    expect(k.workdaysRecorded.count).toBe(2);
    expect(k.keptApartForReview).toEqual({ state: 'available', workdays: 1, hours: 0 });
    expect(k.needsReviewNow).toMatchObject({ total: 1, openFromEarlierDay: 1 });
    expect(nb.charts().hoursByMonth[1]).toMatchObject({ hours: 8, reviewHours: 0 });
    // Three series as drawn, plus today's open workdays; together every workday of the month.
    const today = session('a', '2026-11-20', '09:00', null);
    expect(numbers({ sessions: [normal(), open, today] }).charts().endedByMonth[1]).toMatchObject({ endedByPerson: 1, autoClosed: 0, needsReview: 1, stillOpenToday: 1 });
  });

  it('once that session is closed (and not over 16 hours) its stored hours count normally', () => {
    const closed = session('a', '2026-11-18', '09:41', '18:11', { totalWorkMinutes: 480 });
    const k = numbers({ sessions: [normal(), closed] }).kpis();
    expect(k.workdayHours.hours).toBe(16);
    expect(k.averageWorkday).toMatchObject({ minutes: 480, workdays: 2 });
    expect(k.keptApartForReview).toEqual({ state: 'available', workdays: 0, hours: 0 });
    expect(k.needsReviewNow.total).toBe(0);
  });

  it('a 16h 01m workday is kept apart; a 16h 00m one is counted', () => {
    const over = session('a', '2026-11-05', '06:00', '22:01', { totalWorkMinutes: 961 });
    const k = numbers({ sessions: [normal(), over] }).kpis();
    expect(k.workdayHours.hours).toBe(8);
    expect(k.keptApartForReview).toEqual({ state: 'available', workdays: 1, hours: 16 }); // 961 min
    expect(k.workdayHours.keptApartHours).toBe(16);
    expect(k.needsReviewNow).toMatchObject({ total: 1, over16Hours: 1 });

    const exact = session('a', '2026-11-05', '06:00', '22:00', { totalWorkMinutes: 960 });
    const k2 = numbers({ sessions: [normal(), exact] }).kpis();
    expect(k2.workdayHours.hours).toBe(24); // 480 + 960
    expect(k2.keptApartForReview.workdays).toBe(0);
  });

  it('"people with a workday" counts a person whose only workday is kept apart', () => {
    const b = session('b', '2026-11-05', '06:00', '22:01', { totalWorkMinutes: 961 }); // kept apart for review
    const c = session('c', '2026-11-11', '09:00', '23:59', { status: 'AUTO_CLOSED', autoClosed: true, closureReason: 'AUTO_CLOSE', totalWorkMinutes: 899 });
    const k = numbers({ people: [person('a'), person('b'), person('c'), person('d')], sessions: [normal(), b, c] }).kpis();
    expect(k.workdayHours).toMatchObject({ hours: 8, people: 3 }); // a, b and c; d has no workday
  });

  it('the four "how they ended" series add up to workdays recorded each month', () => {
    const sessions = [
      normal(),
      session('a', '2026-11-18', '09:41', null), // needs review
      session('a', '2026-11-11', '09:00', '23:59', { status: 'AUTO_CLOSED', autoClosed: true, closureReason: 'AUTO_CLOSE', totalWorkMinutes: 899 }),
      session('a', '2026-11-20', '09:00', null), // still open today
      session('a', '2026-10-02', '09:00', '17:00', { totalWorkMinutes: 480 }),
    ];
    const nb = numbers({ sessions });
    for (const m of nb.charts().endedByMonth) {
      const recorded = nb.inDates.filter((d) => d.month === m.month).length;
      expect(m.endedByPerson + m.autoClosed + m.needsReview + m.stillOpenToday).toBe(recorded);
    }
    expect(nb.charts().endedByMonth[1]).toMatchObject({ endedByPerson: 1, autoClosed: 1, needsReview: 1, stillOpenToday: 1 });
  });

  it('an auto-closed workday over 16 hours is counted once, under auto-closed', () => {
    const auto = session('a', '2026-11-11', '06:00', '23:59', { status: 'AUTO_CLOSED', autoClosed: true, closureReason: 'AUTO_CLOSE', totalWorkMinutes: 1000 });
    const k = numbers({ sessions: [normal(), auto] }).kpis();
    expect(k.autoClosed).toMatchObject({ workdays: 1 });
    expect(k.keptApartForReview.workdays).toBe(0);
    expect(k.workdayHours.hours).toBe(8);
  });
});

describe('Workday numbers: the auto-closed list is paged on the server (owner, 11 Dec 2026)', () => {
  // 27 auto-closed workdays of one person, one a day from 1 Oct to 27 Oct.
  const day = (i: number) => `2026-10-${String(i).padStart(2, '0')}`;
  const auto = Array.from({ length: 27 }, (_, k) =>
    session('a', day(k + 1), '09:00', '23:59', { status: 'AUTO_CLOSED', autoClosed: true, closureReason: 'AUTO_CLOSE', totalWorkMinutes: 600 }),
  );

  it(`${AUTO_CLOSED_PAGE_SIZE} a page, newest first; the last page holds the rest`, () => {
    const nb = numbers({ sessions: auto });
    const first = nb.autoClosedPage(1);
    expect(AUTO_CLOSED_PAGE_SIZE).toBe(25);
    expect(first).toMatchObject({ page: 1, pageSize: 25, pages: 2, total: 27 });
    expect(first.rows).toHaveLength(25);
    expect(first.rows[0].day).toBe('2026-10-27');
    expect(first.rows[24].day).toBe('2026-10-03');
    const second = nb.autoClosedPage(2);
    expect(second).toMatchObject({ page: 2, pages: 2, total: 27 });
    expect(second.rows.map((r) => r.day)).toEqual(['2026-10-02', '2026-10-01']);
  });

  it('a page past the end shows the last page; no auto-closed workday is page 1 of 1, empty', () => {
    expect(numbers({ sessions: auto }).autoClosedPage(9)).toMatchObject({ page: 2, pages: 2 });
    expect(numbers({ sessions: [] }).autoClosedPage(3)).toEqual({ rows: [], page: 1, pageSize: 25, pages: 1, total: 0 });
  });
});

describe('Workday numbers: charts', () => {
  it('departments under 5 people are merged into "Other departments"; weekday and start buckets', () => {
    const big = ['a1', 'a2', 'a3', 'a4', 'a5'].map((id) => person(id, 'Alpha'));
    const small = [person('b1', 'Beta'), person('c1', 'Gamma')];
    const sessions = [
      session('a1', '2026-11-16', '08:30', '16:30', { totalWorkMinutes: 480 }), // Monday
      session('a2', '2026-11-17', '08:31', '16:31', { totalWorkMinutes: 420 }), // Tuesday
      session('b1', '2026-11-16', '11:00', '19:00', { totalWorkMinutes: 360 }),
      session('c1', '2026-11-16', '11:01', '19:00', { totalWorkMinutes: 300 }),
    ];
    const c = numbers({ people: [...big, ...small], sessions }).charts();
    expect(c.hoursByDepartment).toEqual([
      { department: 'Alpha', hours: 15, people: 5, workdays: 2, averageWorkdayMinutes: 450 },
      { department: 'Other departments', hours: 11, people: 2, workdays: 2, averageWorkdayMinutes: 330 },
    ]);
    expect(c.averageByWeekday.slice(0, 3)).toEqual([
      { weekday: 'Mon', workdays: 3, averageMinutes: 380 },
      { weekday: 'Tue', workdays: 1, averageMinutes: 420 },
      { weekday: 'Wed', workdays: 0, averageMinutes: null },
    ]);
    expect(Object.fromEntries(c.startTimes.map((s) => [s.bucket, s.workdays]))).toEqual({ '8:30': 1, '9:00': 1, '9:30': 0, '10:00': 0, '10:30': 0, '11:00': 1, Later: 1 });
    expect(workdayStartBucket(0)).toBe('8:30');
  });
});

describe('Workday numbers: people list', () => {
  it(`${PERSON_AUTO_CLOSED_LEVEL} auto-closed days is a reason to look; people who left appear only with workdays`, () => {
    const autos = ['2026-11-02', '2026-11-03', '2026-11-04'].map((d) => session('a', d, '09:00', '23:59', { autoClosed: true, status: 'AUTO_CLOSED', totalWorkMinutes: 899 }));
    const rows = numbers({
      people: [person('a'), person('gone', 'Alpha', { isActive: false }), person('left', 'Alpha', { isActive: false })],
      sessions: [...autos, session('left', '2026-10-01', '09:00', '17:00', { totalWorkMinutes: 480 })],
    }).people();
    expect(rows.map((r) => [r.userId, r.workdays, r.hours, r.autoClosed, r.now, r.reasons])).toEqual([
      ['a', 3, null, 3, 'NO_WORKDAY_TODAY', ['3 auto-closed']],
      ['left', 1, 8, 0, null, []],
    ]);
  });

  it('totals of the list are added up on the server, for Everyone and for Needs attention, from the workdays (not the rounded rows)', () => {
    const autos = ['2026-11-02', '2026-11-03', '2026-11-04'].map((d) => session('a', d, '09:00', '23:59', { autoClosed: true, status: 'AUTO_CLOSED', totalWorkMinutes: 899 }));
    const b1 = session('b', '2026-11-05', '09:00', '16:01', { totalWorkMinutes: 421 });
    const b2 = session('b', '2026-11-06', '09:00', '16:01', { totalWorkMinutes: 421, breakLogs: [brk('MEETING', at('2026-11-06', '10:00'), at('2026-11-06', '11:00'), 60)] });
    const nb = numbers({ people: [person('a'), person('b'), person('c')], sessions: [...autos, b1, b2] });
    expect(nb.peopleTotals(nb.people())).toEqual({
      everyone: { people: 3, workdays: 5, hours: 14, averageWorkdayMinutes: 421, meetingHours: 1, breakHours: 0, autoClosed: 3 },
      needsAttention: { people: 1, workdays: 3, hours: null, averageWorkdayMinutes: null, meetingHours: null, breakHours: null, autoClosed: 3 },
    });
    expect(numbers({ people: [], sessions: [] }).peopleTotals([])).toEqual({
      everyone: { people: 0, workdays: null, hours: null, averageWorkdayMinutes: null, meetingHours: null, breakHours: null, autoClosed: null },
      needsAttention: { people: 0, workdays: null, hours: null, averageWorkdayMinutes: null, meetingHours: null, breakHours: null, autoClosed: null },
    });
  });
});

describe('Workday numbers: empty data gives nulls, never zeros', () => {
  it('no sessions at all', () => {
    const nb = numbers({ people: [person('a')] });
    const k = nb.kpis();
    expect(k.workdayHours).toEqual({ state: 'available', hours: null, people: 0, keptApartHours: null });
    expect(k.meetingHours).toEqual({ state: 'available', hours: null, share: { value: null, numerator: 0, denominator: 0 } });
    expect(k.breakHours.hours).toBeNull();
    expect(k.breakHours.minutesPerWorkday).toBeNull();
    expect(k.workdaysRecorded).toEqual({ state: 'available', count: null, sessions: null });
    expect(k.averageWorkday.minutes).toBeNull();
    expect(k.averageWorkday.lastSix.every((m) => m.minutes === null)).toBe(true);
    expect(k.autoClosed).toMatchObject({ workdays: null, hours: null, share: { value: null } });
    expect(k.notRecorded.map((u) => [u.key, u.state])).toEqual([
      ['idleMinutes', 'unavailable'],
      ['workFromHome', 'unavailable'],
      ['autoCloseConfirmation', 'unavailable'],
    ]);
    const c = nb.charts();
    expect(c.hoursByMonth.map((m) => [m.hours, m.autoClosedHours])).toEqual([
      [null, null],
      [null, null],
    ]);
    expect(c.timeSplit[0]).toMatchObject({ workOutsideMeetings: null, meetings: null, breaksAndCalls: null });
    expect(c.hoursByDepartment).toEqual([]);
    expect(nb.people()[0]).toMatchObject({ workdays: null, hours: null, averageWorkdayMinutes: null, meetingHours: null, breakHours: null, autoClosed: null });
  });

  it('a session that only logged in (no start of work) is not a workday', () => {
    expect(numbers({ sessions: [session('a', '2026-11-10', null, null, { status: 'LOGGED_IN' })] }).kpis().workdaysRecorded.count).toBeNull();
  });
});
