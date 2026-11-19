import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { TVAService } from '../../src/common/services/tva.service';
import { InsightsAvailabilityService } from '../../src/modules/platform/insights/insights-availability.service';
import { InsightsScopeService } from '../../src/modules/platform/insights/insights-scope.service';
import { AttendanceInsightsService } from '../../src/modules/platform/insights/attendance/attendance-insights.service';
import { InsightsController } from '../../src/modules/platform/insights/insights.controller';

function build(opts: { enabled?: boolean | undefined; mode?: string } = {}) {
  const settings = { get: jest.fn().mockResolvedValue(opts.enabled === undefined ? { attendance: false } : { attendance: opts.enabled }) };
  const processing = { mode: jest.fn().mockResolvedValue({ mode: opts.mode ?? 'OFFICIAL' }) };
  const availability = new InsightsAvailabilityService(settings as any, processing as any);
  const hierarchy = { visibleUserIds: jest.fn().mockResolvedValue({ userIds: ['e-1'] }) };
  const scopes = new InsightsScopeService(hierarchy as any);
  const tva = new TVAService({ get: () => undefined } as any);
  jest.spyOn(tva, 'now').mockImplementation(() => new Date('2026-11-19T06:00:00.000Z'));
  // Any database read would throw: these tests prove which paths never reach it.
  const prisma = new Proxy({}, { get: () => { throw new Error('unexpected database read'); } });
  const service = new AttendanceInsightsService(prisma as any, tva, scopes, availability, {} as any, {} as any, {} as any, {} as any);
  const controller = new InsightsController(service, availability);
  return { settings, processing, availability, service, controller };
}

const admin = { id: 'a-1', role: { name: 'ADMIN' }, isHR: false };
const employee = { id: 'e-1', role: { name: 'EMPLOYEE' }, isHR: false };
const lead = { id: 'tl-1', role: { name: 'TEAM_LEAD' }, isHR: false };

describe('insights switch and processing guard', () => {
  it('is off by default: availability says so and every attendance route answers 404', async () => {
    const { controller, settings } = build();
    const off = await controller.getAvailability(admin);
    expect(Object.values(off.dashboards).every((on) => on === false)).toBe(true);
    expect(Object.keys(off.dashboards)).toHaveLength(10);
    expect(settings.get).toHaveBeenCalledWith('insights');
    await expect(controller.today(admin, {})).rejects.toBeInstanceOf(NotFoundException);
    await expect(controller.month(admin, {})).rejects.toBeInstanceOf(NotFoundException);
    await expect(controller.year(admin, {})).rejects.toBeInstanceOf(NotFoundException);
    await expect(controller.me(employee, {})).rejects.toBeInstanceOf(NotFoundException);
  });

  it('an empty or unrelated setting row counts as off', async () => {
    const { availability, settings } = build();
    settings.get.mockResolvedValue({});
    await expect(availability.isOn('attendance')).resolves.toBe(false);
  });

  it('when attendance is on, tells each role its audience and turns on nothing else', async () => {
    const { controller } = build({ enabled: true });
    const cases: Array<[any, string]> = [[admin, 'COMPANY'], [{ ...employee, isHR: true }, 'COMPANY'], [lead, 'TEAM'], [employee, 'SELF']];
    for (const [user, audience] of cases) {
      const result = await controller.getAvailability(user);
      expect(result.audience).toBe(audience);
      expect(result.dashboards.attendance).toBe(true);
      expect(Object.entries(result.dashboards).filter(([, on]) => on).map(([key]) => key)).toEqual(['attendance']);
    }
  });

  it('a dashboard that is on stays closed to roles it is not for', async () => {
    const { controller, settings } = build();
    settings.get.mockResolvedValue({ company: true, people: true, tickets: true });
    const forLead = (await controller.getAvailability(lead)).dashboards;
    expect(forLead).toMatchObject({ company: false, people: false, tickets: true });
    const forHr = (await controller.getAvailability({ ...employee, isHR: true })).dashboards;
    expect(forHr).toMatchObject({ company: false, people: true, tickets: true });
    const forAdmin = (await controller.getAvailability(admin)).dashboards;
    expect(forAdmin).toMatchObject({ company: true, people: true, tickets: true });
  });

  it.each(['DISABLED', 'SHADOW', 'CONFIGURATION_ERROR'])('returns no numbers at all while processing is %s', async (mode) => {
    const { controller } = build({ enabled: true, mode });
    for (const call of [controller.today(admin, {}), controller.month(admin, {}), controller.year(admin, {}), controller.me(employee, {})]) {
      const result = await call;
      expect(result.processing).toEqual({ mode, official: false });
      expect(result.data).toBeNull();
    }
  });

  it('employees and interns cannot open Today, This month or This year', async () => {
    const { controller } = build({ enabled: true, mode: 'SHADOW' });
    for (const viewer of [employee, { ...employee, role: { name: 'INTERN' } }]) {
      await expect(controller.today(viewer, {})).rejects.toBeInstanceOf(ForbiddenException);
      await expect(controller.month(viewer, {})).rejects.toBeInstanceOf(ForbiddenException);
      await expect(controller.year(viewer, {})).rejects.toBeInstanceOf(ForbiddenException);
    }
  });

  it('refuses future periods', async () => {
    const { controller } = build({ enabled: true, mode: 'SHADOW' });
    await expect(controller.today(admin, { date: '2026-11-20' })).rejects.toThrow('future');
    await expect(controller.month(admin, { month: '2026-12' })).rejects.toThrow('future');
    await expect(controller.year(admin, { fy: '2027-2028' })).rejects.toThrow('future');
  });

  it('marks team views as current reports only', async () => {
    const { controller } = build({ enabled: true, mode: 'SHADOW' });
    const result = await controller.today(lead, {});
    expect(result.audience).toEqual({ kind: 'TEAM', departmentId: null, currentReportsOnly: true });
  });
});
