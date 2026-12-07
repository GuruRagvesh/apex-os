import { MyAttendanceV2Controller } from '../../src/modules/platform/attendance/v2/my-attendance-v2.controller';

/**
 * The Today card's own request: GET /attendance/me/v2/today returns today only
 * (the month is not evaluated), for the signed-in employee, and is declared
 * before ':date' so "today" is never parsed as a date.
 */
describe('My Attendance V2: today route', () => {
  const service = { today: jest.fn().mockResolvedValue({ date: '2026-11-16' }), overview: jest.fn(), day: jest.fn() };
  const tva = { companyToday: () => '2026-11-16' };
  const controller = new MyAttendanceV2Controller(service as any, tva as any);

  it('returns today for the signed-in user without evaluating the month', async () => {
    await expect(controller.today({ id: 'user-1' })).resolves.toEqual({ date: '2026-11-16' });
    expect(service.today).toHaveBeenCalledWith('user-1', '2026-11-16');
    expect(service.overview).not.toHaveBeenCalled();
    expect(service.day).not.toHaveBeenCalled();
  });

  it('is declared before the :date route', () => {
    const order = Object.getOwnPropertyNames(MyAttendanceV2Controller.prototype);
    expect(order.indexOf('today')).toBeGreaterThan(-1);
    expect(order.indexOf('today')).toBeLessThan(order.indexOf('day'));
  });
});
