import { DASH } from '../tickets/tickets-query';
import { dayLabel, grp, hm, reviewDetail, viewFromHash, weekdaysShown, workdayParams } from '../workday/workday-query';
import type { NeedsReviewRow } from '../workday/workday-types';

describe('Workday views: the design hashes in the URL', () => {
  it.each([
    ['#overview', 'overview'],
    ['#attention', 'attention'],
    ['#people', 'people'],
    ['people', 'people'],
    ['', 'overview'],
    ['#today', 'overview'],
    ['#nonsense', 'overview'],
  ])('%s opens %s', (hash, view) => {
    expect(viewFromHash(hash)).toBe(view);
  });
});

describe('the query string', () => {
  it('only what is set, trimmed; the auto-closed page only past page 1', () => {
    expect(workdayParams({ from: '2026-04', to: '', departmentId: ' d1 ', q: '  ' })).toEqual({ from: '2026-04', departmentId: 'd1' });
    expect(workdayParams({ from: '', to: '', departmentId: '', q: 'asha' }, 1)).toEqual({ q: 'asha' });
    expect(workdayParams({ from: '', to: '', departmentId: '', q: '' }, 3)).toEqual({ page: '3' });
  });
});

describe('numbers as the design writes them', () => {
  it('minutes as hours and minutes; missing is "—", never 0h', () => {
    expect(hm(493.09)).toBe('8h 13m');
    expect(hm(1005)).toBe('16h 45m');
    expect(hm(59.7)).toBe('1h 00m');
    expect(hm(0)).toBe('0h 00m');
    expect(hm(null)).toBe(DASH);
    expect(hm(undefined)).toBe(DASH);
  });

  it('chart values: whole numbers with Indian grouping, decimals as they are', () => {
    expect(grp(1017)).toBe('1,017');
    expect(grp(102345)).toBe('1,02,345');
    expect(grp(7.9)).toBe('7.9');
  });

  it('a company date as "Sat 28 Nov"', () => {
    expect(dayLabel('2026-11-28')).toBe('Sat 28 Nov');
    expect(dayLabel('2026-11-02')).toBe('Mon 02 Nov');
    expect(dayLabel('')).toBe(DASH);
  });

  it('Sunday shows only when it has workdays', () => {
    const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((weekday) => ({ weekday, workdays: 4, averageMinutes: 480 }));
    expect(weekdaysShown(days).map((d) => d.weekday)).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
    days[6] = { weekday: 'Sun', workdays: 0, averageMinutes: null };
    expect(weekdaysShown(days).map((d) => d.weekday)).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']);
  });
});

describe('Needs review: the Detail column', () => {
  const base: NeedsReviewRow = { kind: 'openFromEarlierDay', userId: 'u', person: 'Test Person', department: null, isTeamLead: false, day: '2026-11-28', startedAt: '2026-11-28T04:11:00.000Z', endedAt: null, minutes: 0 };
  it('still open: the start in the company time zone, and 0 hours until closed', () => {
    expect(reviewDetail(base, 'Asia/Kolkata')).toBe('Started 09:41, never ended · counts 0 hours until closed');
  });
  it('over 16 hours: the hours recorded, kept apart', () => {
    expect(reviewDetail({ ...base, kind: 'over16Hours', minutes: 1000 }, 'Asia/Kolkata')).toBe('16h 40m recorded · kept apart');
  });
  it('end before start: both times', () => {
    expect(reviewDetail({ ...base, kind: 'endBeforeStart', startedAt: '2026-11-28T04:30:00.000Z', endedAt: '2026-11-28T03:30:00.000Z' }, 'Asia/Kolkata')).toBe(
      'Ended 09:00, before its start at 10:00',
    );
  });
});
