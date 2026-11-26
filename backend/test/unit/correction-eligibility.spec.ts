/**
 * When "Request correction" is offered (shift 9:30–6:30, flexi to 10:30, 9 hours).
 * Only after punch-out, and only when the day has a problem. Worked time is the
 * sessions added up; gaps between sessions are not work.
 */
import { correctionNeeded, sessionRecord } from '../../src/modules/platform/attendance/v2/correction-eligibility';

const TZ = 'Asia/Kolkata';
const DATE = '2026-11-20';
const TODAY = '2026-11-26';
const at = (hhmm: string, date = DATE) => new Date(`${date}T${hhmm}:00+05:30`);
const span = (from: string, to: string | null) => ({ start: at(from), end: to ? at(to) : null });

function result(over: any = {}) {
  return {
    official: true,
    status: 'PRESENT',
    exceptionFlags: [],
    punchInAt: at('09:45'),
    punchOutAt: at('18:45'),
    lateMinutes: 0,
    presenceMinutes: 540,
    requiredMinutes: 540,
    ...over,
  } as any;
}
const check = (r: any, sessions = [span('09:45', '18:45')], date = DATE) =>
  correctionNeeded({ date, companyToday: TODAY, result: r, sessions, timeZone: TZ });

describe('Request correction button', () => {
  it('E1. a clean full day (in within flexi, out after 6:30, 9 hours) has no button', () => {
    expect(check(result())).toBe(false);
  });

  it('E2. punch-in after 10:30 (late) shows the button', () => {
    expect(check(result({ status: 'LATE', lateMinutes: 15, punchInAt: at('10:45'), punchOutAt: at('19:50') }), [span('10:45', '19:50')])).toBe(true);
  });

  it('E3. punch-out before 6:30 shows the button even with 9 hours', () => {
    expect(check(result({ punchInAt: at('09:00'), punchOutAt: at('18:15') }), [span('09:00', '18:15')])).toBe(true);
  });

  it('E4. short hours show the button', () => {
    expect(check(result({ punchInAt: at('10:00'), punchOutAt: at('18:40'), presenceMinutes: 520 }), [span('10:00', '18:40')])).toBe(true);
  });

  it('E5. a half day keeps its status and still shows the button', () => {
    expect(check(result({ status: 'HALF_DAY', punchOutAt: at('14:00') }), [span('09:30', '14:00')])).toBe(true);
  });

  it('E6. gaps between sessions are not work: 9:30–1:00 + 3:00–7:00 is 7.5 h, so the button shows', () => {
    const sessions = [span('09:30', '13:00'), span('15:00', '19:00')];
    expect(sessionRecord(sessions)).toEqual({ count: 2, workedMinutes: 450 });
    expect(check(result({ punchInAt: at('09:30'), punchOutAt: at('19:00'), presenceMinutes: 570 }), sessions)).toBe(true);
  });

  it('E7. sessions that add up to 9 h, in within flexi and out after 6:30, have no button', () => {
    const sessions = [span('09:30', '13:00'), span('13:30', '19:00')];
    expect(sessionRecord(sessions).workedMinutes).toBe(540);
    expect(check(result({ punchInAt: at('09:30'), punchOutAt: at('19:00'), presenceMinutes: 570 }), sessions)).toBe(false);
  });

  it('E8. not punched out yet: no button', () => {
    expect(check(result({ exceptionFlags: ['WORKDAY_STILL_OPEN'] }))).toBe(false);
    expect(check(result(), [span('09:30', '13:00'), span('14:00', null)])).toBe(false);
  });

  it('E9. missing punch-out and absence show the button', () => {
    expect(check(result({ status: 'MISSING_PUNCH', exceptionFlags: ['MISSING_PUNCH_OUT'], punchOutAt: null }))).toBe(true);
    expect(check(result({ status: 'ABSENT', punchInAt: null, punchOutAt: null, presenceMinutes: null }), [])).toBe(true);
  });

  it('E9b. today before any punch has no button; an unreported absence (recorded as unpaid leave) on a past day has one', () => {
    expect(correctionNeeded({ date: TODAY, companyToday: TODAY, result: result({ status: 'ABSENT', punchInAt: null, punchOutAt: null }), sessions: [], timeZone: TZ })).toBe(false);
    expect(check(result({ status: 'LWP', calculationReason: 'UNREPORTED_ABSENCE_LWP', punchInAt: null, punchOutAt: null }), [])).toBe(true);
  });

  it('E10. holidays, weekly offs, approved leave and future days have no button', () => {
    for (const status of ['HOLIDAY', 'WEEKLY_OFF', 'LEAVE', 'LWP']) expect(check(result({ status }), [])).toBe(false);
    expect(check(result(), [span('09:45', '18:45')], '2026-11-30')).toBe(false);
    expect(check(null)).toBe(false);
  });

  it('E11. today, after punch-out, follows the same rules', () => {
    const today = (hhmm: string) => at(hhmm, TODAY);
    const r = result({ punchInAt: today('09:40'), punchOutAt: today('17:00'), presenceMinutes: 440 });
    expect(correctionNeeded({ date: TODAY, companyToday: TODAY, result: r, sessions: [{ start: today('09:40'), end: today('17:00') }], timeZone: TZ })).toBe(true);
  });

  it('E12. a day already corrected by an approved request is judged on the corrected times', () => {
    expect(check(result({ exceptionFlags: ['CORRECTED_BY_REGULARIZATION'], presenceMinutes: 545 }), [span('09:45', '13:00')])).toBe(false);
  });
});
