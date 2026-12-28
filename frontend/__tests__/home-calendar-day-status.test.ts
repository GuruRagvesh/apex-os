import { evidenceByDate, homeDayLook, homeDayShimmers, homeDayStatusLabel } from '@/components/attendance-v2/home/HomeCalendarPanel';
import { presentDay } from '@/components/attendance-v2/status-presentation';
import type { MyAttendanceDayV2 } from '@/components/attendance-v2/my-attendance-v2-api';

function label(outcome: string, extra: Partial<MyAttendanceDayV2> = {}) {
  const day = { outcome, modifiers: [], isInProgress: false, ...extra } as unknown as MyAttendanceDayV2;
  return homeDayStatusLabel(outcome, presentDay(day).label);
}

describe('Home calendar: status words in each day box', () => {
  it('uses the legend names for each day type', () => {
    expect(label('PRESENT')).toBe('Present');
    expect(label('ABSENT')).toBe('Absent');
    expect(label('LEAVE')).toBe('Leave');
    expect(label('LWP')).toBe('Unpaid leave');
    expect(label('HALF_DAY')).toBe('Half day');
    expect(label('HOLIDAY')).toBe('Holiday');
    expect(label('WEEKLY_OFF')).toBe('Weekly off');
    expect(label('UNRESOLVED')).toBe('Needs review');
  });

  it('names every late or short-hours variant "Late / Short hours"', () => {
    for (const modifiers of [['LATE'], ['LATE_EXEMPTED'], ['INSUFFICIENT_PRESENCE'], ['INSUFFICIENT_EFFECTIVE_WORK'], ['LATE', 'INSUFFICIENT_PRESENCE']]) {
      expect(label('PRESENT', { modifiers } as Partial<MyAttendanceDayV2>)).toBe('Late / Short hours');
    }
  });

  it('keeps Regularized and Working', () => {
    expect(label('PRESENT', { modifiers: ['REGULARIZED', 'LATE'] } as Partial<MyAttendanceDayV2>)).toBe('Regularized');
    expect(label('UNRESOLVED', { isInProgress: true })).toBe('Working');
    expect(label('PRESENT', { isInProgress: true })).toBe('Working');
  });
});

describe('Home calendar: own punch evidence by day', () => {
  it('finds a punch whose business date arrives as a UTC-midnight timestamp', () => {
    const rows = [
      { id: 'in1', type: 'PUNCH_IN', businessDate: '2026-12-18T00:00:00.000Z', serverOccurredAt: '2026-12-18T07:47:06.081Z', photoAssetId: 'p1' },
      { id: 'out1', type: 'PUNCH_OUT', businessDate: '2026-12-17T00:00:00.000Z', serverOccurredAt: '2026-12-17T13:30:00.000Z', photoAssetId: null },
    ] as any;
    const map = evidenceByDate(rows);
    expect(map.get('2026-12-18')?.in?.id).toBe('in1');
    expect(map.get('2026-12-17')?.out?.id).toBe('out1');
    expect(map.has('2026-12-18T00:00:00.000Z')).toBe(false);
  });
});

describe('Home day card: final legend (19 Dec 2026)', () => {
  const look = (outcome: string, extra: Partial<MyAttendanceDayV2> = {}) =>
    homeDayLook({ outcome, modifiers: [], isInProgress: false, ...extra } as unknown as MyAttendanceDayV2, outcome);

  it('shows Absent and Unpaid leave as one red No show', () => {
    expect(look('ABSENT')).toEqual({ kind: 'No show', label: 'No show', color: '#D94B68' });
    expect(look('LWP')).toEqual({ kind: 'No show', label: 'No show', color: '#D94B68' });
  });

  it('shows approved leave in sky blue and today in navy', () => {
    expect(look('LEAVE')).toEqual({ kind: 'Approved leave', label: 'Approved leave', color: '#0284C7' });
    expect(look('PRESENT', { isInProgress: true })).toEqual({ kind: 'Working (today)', label: 'Working', color: '#18468B' });
  });

  it('keeps the other colours and names a late day under the orange entry', () => {
    expect(look('PRESENT')).toMatchObject({ kind: 'Present', color: '#0D8A62' });
    expect(look('PRESENT', { modifiers: ['LATE'] } as Partial<MyAttendanceDayV2>)).toEqual({ kind: 'Late / Short hours', label: 'Late', color: '#C45C0A' });
    expect(look('HALF_DAY')).toMatchObject({ kind: 'Half day', color: '#7C3AED' });
    expect(look('PRESENT', { modifiers: ['REGULARIZED'] } as Partial<MyAttendanceDayV2>)).toMatchObject({ kind: 'Regularized', color: '#218B52' });
    // A day away keeps its own words: an absence HR entered must not look like a good day.
    expect(look('ABSENT', { modifiers: ['REGULARIZED'] } as Partial<MyAttendanceDayV2>)).toMatchObject({ kind: 'No show' });
    expect(look('LEAVE', { modifiers: ['REGULARIZED'] } as Partial<MyAttendanceDayV2>)).toMatchObject({ kind: 'Approved leave' });
    expect(look('WEEKLY_OFF')).toMatchObject({ kind: 'Weekly off', color: '#2767B0' });
    expect(look('UNRESOLVED')).toMatchObject({ kind: 'Needs review', color: '#6F7F94' });
  });

  it('names the holiday on its card', () => {
    expect(look('HOLIDAY', { calendar: { holidayName: 'Christmas' } } as Partial<MyAttendanceDayV2>)).toEqual({ kind: 'Holiday', label: 'Holiday · Christmas', color: '#D9A514' });
    expect(look('HOLIDAY').label).toBe('Holiday');
  });
});

describe('Home day card: which days shimmer (19 Dec 2026)', () => {
  it('shimmers only Needs review, Holiday, birthdays and work anniversaries', () => {
    expect(homeDayShimmers('Needs review', false)).toBe(true);
    expect(homeDayShimmers('Holiday', false)).toBe(true);
    expect(homeDayShimmers(null, true)).toBe(true);
    expect(homeDayShimmers('Present', true)).toBe(true);
    for (const kind of ['Present', 'Late / Short hours', 'Half day', 'No show', 'Approved leave', 'Regularized', 'Weekly off', 'Working (today)']) {
      expect(homeDayShimmers(kind, false)).toBe(false);
    }
    expect(homeDayShimmers(null, false)).toBe(false);
    expect(homeDayShimmers(null, false, true)).toBe(true);
    expect(homeDayShimmers('Present', false, true)).toBe(true);
  });
});
