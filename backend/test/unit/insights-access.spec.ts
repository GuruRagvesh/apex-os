import { ForbiddenException } from '@nestjs/common';
import { TVAService } from '../../src/common/services/tva.service';
import { InsightsAccessService } from '../../src/modules/platform/insights/insights-access.service';
import { InsightsScopeService } from '../../src/modules/platform/insights/insights-scope.service';
import { AttendanceInsightsService } from '../../src/modules/platform/insights/attendance/attendance-insights.service';
import { InsightsController } from '../../src/modules/platform/insights/insights.controller';
import { DASHBOARD_KEYS, type DashboardKey } from '../../src/modules/platform/insights/insights-dashboards';

/**
 * The Insights dashboards are always on (owner decision, 24 Nov 2026: the
 * switches were removed). Who may open each tab is decided by role only, on
 * the server: GET /insights/access tells the page, and every dashboard route
 * answers 403 to the others.
 */

const ROLES: Record<string, any> = {
  employee: { id: 'e-1', role: { name: 'EMPLOYEE' }, isHR: false },
  intern: { id: 'i-1', role: { name: 'INTERN' }, isHR: false },
  teamLead: { id: 'tl-1', role: { name: 'TEAM_LEAD' }, isHR: false },
  manager: { id: 'm-1', role: { name: 'MANAGER' }, isHR: false },
  hrEmployee: { id: 'h-1', role: { name: 'EMPLOYEE' }, isHR: true },
  hrManager: { id: 'h-2', role: { name: 'MANAGER' }, isHR: true },
  admin: { id: 'a-1', role: { name: 'ADMIN' }, isHR: false },
  superAdmin: { id: 's-1', role: { name: 'SUPER_ADMIN' }, isHR: false },
};

const TEAM_TABS: DashboardKey[] = ['attendance', 'leave', 'workday', 'tickets', 'projects'];
const COMPANY_TABS: DashboardKey[] = [...TEAM_TABS, 'people', 'assets', 'dataHealth'];
/** The owner's access rule, exactly. */
const EXPECTED: Record<string, DashboardKey[]> = {
  employee: ['attendance'],
  intern: ['attendance'],
  teamLead: TEAM_TABS,
  manager: TEAM_TABS,
  hrEmployee: COMPANY_TABS,
  hrManager: COMPANY_TABS,
  admin: [...DASHBOARD_KEYS],
  superAdmin: [...DASHBOARD_KEYS],
};
const AUDIENCE: Record<string, string> = {
  employee: 'SELF', intern: 'SELF', teamLead: 'TEAM', manager: 'TEAM',
  hrEmployee: 'COMPANY', hrManager: 'COMPANY', admin: 'COMPANY', superAdmin: 'COMPANY',
};

/** Every model answers "nothing stored"; the calendar is unavailable (so coverage is null). */
function emptyPrisma() {
  const model = () => ({
    findMany: jest.fn().mockResolvedValue([]),
    findFirst: jest.fn().mockResolvedValue(null),
    findUnique: jest.fn().mockResolvedValue(null),
    groupBy: jest.fn().mockResolvedValue([]),
    count: jest.fn().mockResolvedValue(0),
  });
  const models = new Map<string, ReturnType<typeof model>>();
  return new Proxy({}, { get: (_t, name: string) => (models.has(name) ? models.get(name) : (models.set(name, model()), models.get(name))) });
}

function build(mode = 'DISABLED') {
  const processing = { mode: jest.fn().mockResolvedValue({ mode }) };
  const access = new InsightsAccessService(processing as any);
  const scopes = new InsightsScopeService({ visibleUserIds: jest.fn().mockResolvedValue({ userIds: ['e-1'] }) } as any);
  const tva = new TVAService({ get: () => undefined } as any);
  jest.spyOn(tva, 'now').mockImplementation(() => new Date('2026-11-19T06:00:00.000Z'));
  const service = new AttendanceInsightsService(emptyPrisma() as any, tva, scopes, access, {} as any, {} as any, {} as any);
  return { access, controller: new InsightsController(service, access) };
}

describe('insights access: always on, by role only', () => {
  it.each(Object.keys(ROLES))('%s: GET /insights/access lists exactly its tabs, with its audience', (role) => {
    const result = build().controller.getAccess(ROLES[role]);
    expect(Object.entries(result.dashboards).filter(([, on]) => on).map(([key]) => key).sort()).toEqual([...EXPECTED[role]].sort());
    expect(Object.keys(result.dashboards)).toHaveLength(10);
    expect(result.audience).toBe(AUDIENCE[role]);
  });

  it.each(Object.keys(ROLES))('%s: the server answers 403 for every other tab', (role) => {
    const { access } = build();
    for (const key of DASHBOARD_KEYS) {
      const allowed = EXPECTED[role].includes(key);
      if (allowed) expect(() => access.assertMayRead(key, ROLES[role])).not.toThrow();
      else expect(() => access.assertMayRead(key, ROLES[role])).toThrow(ForbiddenException);
    }
  });
});

describe('attendance dashboard: numbers in every processing mode (owner decision, 24 Nov 2026)', () => {
  it.each(['DISABLED', 'SHADOW', 'CONFIGURATION_ERROR', 'OFFICIAL'])('%s: numbers are sent, built from stored day records, with coverage', async (mode) => {
    const { controller } = build(mode);
    for (const [user, query] of [
      [ROLES.admin, { period: 'today' }],
      [ROLES.admin, { period: 'year' }],
      [ROLES.employee, {}],
      [ROLES.manager, { view: 'me' }],
    ] as const) {
      const result = await controller.dashboard(user, query as any);
      expect(result.processing).toEqual({ mode, official: mode === 'OFFICIAL' });
      expect(result.data).not.toBeNull();
      expect(result.data).toHaveProperty('kpis');
      expect(result.data).toHaveProperty('coverage');
    }
  });

  it('the employee "myself" view still works: an employee sees only themselves', async () => {
    const { controller } = build();
    const result = await controller.dashboard(ROLES.employee, {});
    expect(result.audience.kind).toBe('SELF');
    expect(result.data.filters.people.every((p) => p.id === ROLES.employee.id)).toBe(true);
  });

  it('refuses future periods', async () => {
    const { controller } = build();
    await expect(controller.dashboard(ROLES.admin, { period: 'today', date: '2026-11-20' })).rejects.toThrow('future');
    await expect(controller.dashboard(ROLES.admin, { period: 'month', month: '2026-12' })).rejects.toThrow('future');
    await expect(controller.dashboard(ROLES.admin, { period: 'year', fy: '2027-2028' })).rejects.toThrow('future');
  });

  it('marks team views as current reports only', async () => {
    const { controller } = build();
    const result = await controller.dashboard(ROLES.teamLead, {});
    expect(result.audience).toEqual({ kind: 'TEAM', departmentId: null, currentReportsOnly: true });
  });
});
