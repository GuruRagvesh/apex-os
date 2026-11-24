// The per-day workday rules the Night Blue dashboard (03) counts with.
import { nowStateOf, summarizeDay } from '../../src/modules/platform/insights/workday/workday.definitions';

const ist = (date: string, hhmm = '00:00') => new Date(`${date}T${hhmm}:00.000+05:30`);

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
});
