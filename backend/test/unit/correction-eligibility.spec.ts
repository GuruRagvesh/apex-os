/**
 * When "Request correction" is offered: the production rule. Every past day,
 * and today once punched out. The work-session record adds sessions up;
 * gaps between sessions are not work.
 */
import { correctionNeeded, sessionRecord } from '../../src/modules/platform/attendance/v2/correction-eligibility';

const DATE = '2026-11-20';
const TODAY = '2026-11-26';
const at = (hhmm: string, date = DATE) => new Date(`${date}T${hhmm}:00+05:30`);
const span = (from: string, to: string | null) => ({ start: at(from), end: to ? at(to) : null });
const closed = { exceptionFlags: [] } as any;
const open = { exceptionFlags: ['WORKDAY_STILL_OPEN'] } as any;

describe('Request correction button', () => {
  it('E1. every past day shows the button, clean days included', () => {
    expect(correctionNeeded({ date: DATE, companyToday: TODAY, result: closed })).toBe(true);
    expect(correctionNeeded({ date: DATE, companyToday: TODAY, result: null })).toBe(true);
  });

  it('E2. today shows it only after punch-out', () => {
    expect(correctionNeeded({ date: TODAY, companyToday: TODAY, result: open })).toBe(false);
    expect(correctionNeeded({ date: TODAY, companyToday: TODAY, result: closed })).toBe(true);
    expect(correctionNeeded({ date: TODAY, companyToday: TODAY, result: null })).toBe(false);
  });

  it('E3. future days never show it', () => {
    expect(correctionNeeded({ date: '2026-11-30', companyToday: TODAY, result: closed })).toBe(false);
  });
});

describe('Work-session record', () => {
  it('S1. sessions are added up; the gap between them is not work', () => {
    expect(sessionRecord([span('09:30', '13:00'), span('15:00', '19:00')])).toEqual({ count: 2, workedMinutes: 450 });
  });

  it('S2. an open session is counted but adds no time', () => {
    expect(sessionRecord([span('09:30', '13:00'), span('14:00', null)])).toEqual({ count: 2, workedMinutes: 210 });
    expect(sessionRecord([span('09:30', null)])).toEqual({ count: 1, workedMinutes: null });
  });
});
