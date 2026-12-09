// The auto-close cutoff and the "today" check must use the same timezone: the
// company timezone. They used to disagree (cutoff from policy.timezone, today
// from COMPANY_TIMEZONE), so from 18:30 to 00:01 UTC an India-time company
// date was paired with a UTC cutoff and sessions did not close.
import { formatInTimeZone } from 'date-fns-tz';
import {
  shouldPolicyAutoStop,
  buildCompanyDateTimeUtc,
  autoCloseConsentDue,
} from '../../src/modules/platform/workday/workday.policy.helper';

const COMPANY_TZ = 'Asia/Kolkata';
// A policy whose own timezone field disagrees with the company timezone.
const policy = { autoClose: true, autoCloseTime: '00:01', timezone: 'UTC' };
const idleSession = { logoutAt: null, status: 'IDLE' };

describe('auto-close uses the company timezone for both the date and the cutoff', () => {
  // Instants across the old failure window, 18:30 to 00:01 UTC.
  const instants = ['2026-06-10T18:45:00.000Z', '2026-06-10T21:00:00.000Z', '2026-06-10T23:59:00.000Z'];

  it.each(instants)('at %s the cutoff is 00:01 on the company date, in company time', (iso) => {
    const now = new Date(iso);
    const today = formatInTimeZone(now, COMPANY_TZ, 'yyyy-MM-dd'); // 2026-06-11
    const res = shouldPolicyAutoStop(idleSession, {}, policy, now, today, today, COMPANY_TZ);
    expect(res.shouldStop).toBe(true);
    expect(res.cutoffUtc).toEqual(buildCompanyDateTimeUtc(today, '00:01', COMPANY_TZ));
    expect(res.cutoffUtc!.toISOString()).toBe('2026-06-10T18:31:00.000Z');
  });

  it('before the cutoff in company time nothing stops, whatever policy.timezone says', () => {
    const p = { autoClose: true, autoCloseTime: '20:00', timezone: 'UTC' };
    const now = new Date('2026-06-10T14:00:00.000Z'); // 19:30 in India: before the 20:00 cutoff
    const today = formatInTimeZone(now, COMPANY_TZ, 'yyyy-MM-dd');
    expect(shouldPolicyAutoStop(idleSession, {}, p, now, today, today, COMPANY_TZ).shouldStop).toBe(false);
    const after = new Date('2026-06-10T14:45:00.000Z'); // 20:15 in India
    expect(shouldPolicyAutoStop(idleSession, {}, p, after, today, today, COMPANY_TZ).shouldStop).toBe(true);
  });

  it('the consent prompt is due at the same instant the scheduler would stop', () => {
    const p = { autoClose: true, autoCloseTime: '20:00', timezone: 'UTC' };
    expect(autoCloseConsentDue(new Date('2026-06-10T14:29:00.000Z'), p, COMPANY_TZ)).toEqual({ due: false, autoCloseTime: '20:00' });
    expect(autoCloseConsentDue(new Date('2026-06-10T14:30:00.000Z'), p, COMPANY_TZ)).toEqual({ due: true, autoCloseTime: '20:00' });
    expect(autoCloseConsentDue(new Date('2026-06-10T14:30:00.000Z'), { ...p, autoClose: false }, COMPANY_TZ)).toEqual({ due: false, autoCloseTime: null });
  });
});
