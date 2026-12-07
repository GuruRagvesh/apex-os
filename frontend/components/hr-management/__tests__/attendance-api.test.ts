// The Attendance tab's decisions and transfers must be the
// Attendance Console's own calls: same endpoint, same body. Each check below
// calls the HR function and the Console's function and compares what they send.
const patch = jest.fn();
const get = jest.fn();
jest.mock('@apex/shared-auth', () => ({ api: { patch: (...a: unknown[]) => patch(...a), get: (...a: unknown[]) => get(...a) }, unwrap: (p: unknown) => p }));

import { attendanceApi } from '../attendance/attendance-api';
import { decideUnifiedRequest, forwardUnifiedRequest } from '../../attendance/review-queue-api';

beforeEach(() => {
  patch.mockReset().mockResolvedValue({});
  get.mockReset().mockResolvedValue(new Blob(['x']));
  (URL as unknown as { createObjectURL: () => string }).createObjectURL = () => 'blob:x';
  (URL as unknown as { revokeObjectURL: () => void }).revokeObjectURL = () => undefined;
});

const sent = () => patch.mock.calls.map((c) => [c[0], JSON.parse(JSON.stringify(c[1] ?? null))]);

describe('Attendance tab decisions use the Console review-queue endpoint', () => {
  it('leave approve and reject send exactly what the Console sends (routing, forward lock and self-review stay on the server)', async () => {
    await attendanceApi.decideLeave('lv-1', 'APPROVE');
    await attendanceApi.decideLeave('lv-1', 'REJECT');
    const hr = sent();
    patch.mockClear();
    await decideUnifiedRequest({ requestType: 'LEAVE_REQUEST', id: 'lv-1' }, 'APPROVE');
    await decideUnifiedRequest({ requestType: 'LEAVE_REQUEST', id: 'lv-1' }, 'REJECT');
    expect(hr).toEqual(sent());
    expect(hr[0][0]).toBe('/review-queue/LEAVE_REQUEST/lv-1/decision');
    expect(hr.every(([url]) => !String(url).startsWith('/leave/'))).toBe(true);
  });

  it('a status correction is approved for a granted status, as in the Console', async () => {
    await attendanceApi.decideCorrection('rg-1', 'APPROVE', 'Badge log', 'HALF_DAY');
    const hr = sent();
    patch.mockClear();
    await decideUnifiedRequest({ requestType: 'ATTENDANCE_CORRECTION', id: 'rg-1' }, 'APPROVE', 'Badge log', 'HALF_DAY');
    expect(hr).toEqual(sent());
    expect(hr[0]).toEqual(['/review-queue/ATTENDANCE_CORRECTION/rg-1/decision', { decision: 'APPROVE', reason: 'Badge log', grantedStatus: 'HALF_DAY' }]);
  });

  it('"Transfer to…" is the Console forward', async () => {
    await attendanceApi.forward({ requestType: 'LEAVE_REQUEST', id: 'lv-2' }, 'u-7', 'On leave this week');
    const hr = sent();
    patch.mockClear();
    await forwardUnifiedRequest({ requestType: 'LEAVE_REQUEST', id: 'lv-2' }, 'u-7', 'On leave this week');
    expect(hr).toEqual(sent());
  });

  it('other approvals decide through the same endpoint', async () => {
    await attendanceApi.decideOther({ requestType: 'SALES_CRM_ACCESS_REQUEST', id: 's-1' }, 'REJECT', 'Not needed');
    expect(sent()[0]).toEqual(['/review-queue/SALES_CRM_ACCESS_REQUEST/s-1/decision', { decision: 'REJECT', reason: 'Not needed' }]);
  });
});

describe("Monthly report download: the HR register's own people, the Console's file", () => {
  it.each(['xlsx', 'zip'] as const)('%s: HR endpoint with the month, format and the register filters', async (format) => {
    await attendanceApi.downloadMonthlyReport({ departmentId: 'd1', type: undefined, search: ' Asha ' } as never, '2026-11', format);
    expect(get).toHaveBeenCalledTimes(1);
    expect(get.mock.calls[0][0]).toBe('/hr-analytics/attendance/monthly/export');
    expect(get.mock.calls[0][1]).toEqual({ params: { month: '2026-11', format, departmentId: 'd1', search: 'Asha' }, responseType: 'blob' });
    expect(String(get.mock.calls[0][0])).not.toContain('/attendance/console/');
  });
});
