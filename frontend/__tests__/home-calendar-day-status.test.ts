import { evidenceByDate, homeDayStatusLabel } from '@/components/attendance-v2/home/HomeCalendarPanel';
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
