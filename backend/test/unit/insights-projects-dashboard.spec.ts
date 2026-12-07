import { LONG_RUNNING_TIMER_HOURS } from '../../src/modules/platform/insights/insights-shared.definitions';
import { buildProjectsDashboard, type HoursLog, type ProjectFacts, type ProjectsDashboardInput } from '../../src/modules/platform/insights/projects/projects-dashboard';
import {
  PROJECTS_CHART_KEYS,
  PROJECTS_DASHBOARD_CHARTS,
  PROJECTS_DASHBOARD_NUMBERS,
  PROJECTS_FLAG_RULES,
  PROJECTS_KPI_KEYS,
  logSeconds,
  projectsFlags,
  type ProjectsFlagInput,
} from '../../src/modules/platform/insights/projects/projects.definitions';

const NOW = new Date('2026-11-19T06:00:00.000Z'); // Thu 19 Nov 2026 11:30 IST
const HOUR = 3600;

const DEPT: Record<string, { id: string | null; name: string | null }> = {
  a1: { id: 'da', name: 'Alpha' },
  b1: { id: 'db', name: 'Beta' },
  n1: { id: null, name: null },
};

const log = (userId: string, projectId: string | null, businessDate: string, seconds: number, over: Partial<HoursLog> = {}): HoursLog => ({
  userId,
  projectId,
  businessDate,
  seconds,
  startedAt: new Date(`${businessDate}T04:00:00.000Z`),
  endedAt: new Date(new Date(`${businessDate}T04:00:00.000Z`).getTime() + seconds * 1000),
  ...over,
});

const project = (id: string, dept: string | null, over: Partial<ProjectFacts> = {}): ProjectFacts => ({
  id,
  department: dept ? { id: dept, name: dept === 'da' ? 'Alpha' : 'Beta' } : { id: null, name: null },
  running: true,
  behind: false,
  activeFrom: '2026-04-10',
  ...over,
});

const MONTHS = ['2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12', '2027-01', '2027-02', '2027-03'];

function input(over: Partial<ProjectsDashboardInput> = {}): ProjectsDashboardInput {
  return {
    kind: 'year',
    key: '2026-2027',
    from: '2026-04-01',
    to: '2027-03-31',
    until: '2026-11-19',
    today: '2026-11-19',
    now: NOW,
    series: { bucket: 'month', keys: MONTHS },
    logs: [
      log('a1', 'P1', '2026-10-05', 2 * HOUR),
      log('a1', null, '2026-11-02', 3 * HOUR),
      log('b1', null, '2026-11-18', 1 * HOUR),
      log('n1', null, '2026-11-18', 4 * HOUR),
      log('n1', 'P2', '2026-11-19', 1 * HOUR),
    ],
    departmentOf: (userId) => DEPT[userId],
    projects: [
      project('P1', 'da', { behind: true }),
      project('P2', 'da'),
      project('P3', null, { behind: true, activeFrom: '2026-11-05' }),
      project('P4', 'db', { running: false, activeFrom: '2026-12-01' }),
    ],
    ...over,
  };
}

describe('insights 05 Accounts and Projects: Night Blue payload', () => {
  it('six KPIs and six charts, keys in SPEC order, labels word for word', () => {
    expect(PROJECTS_KPI_KEYS).toEqual(['activeAccounts', 'activeProjects', 'totalHours', 'outputsDelivered', 'projectsBehind', 'unassignedHours']);
    expect(PROJECTS_DASHBOARD_NUMBERS.map((n) => n.label)).toEqual([
      'Active Accounts', 'Active Projects', 'Total Hours', 'Outputs Delivered', 'Projects Behind', 'Unassigned Hours',
    ]);
    expect(PROJECTS_DASHBOARD_CHARTS.map((n) => n.label)).toEqual([
      'Hours by Month and Account', 'Hours by Account', 'Hours by Department and Account',
      'Hours vs Outputs by Account', 'Active Projects Trend', 'Projects Behind by Department',
    ]);
    expect(PROJECTS_DASHBOARD_CHARTS.map((n) => n.id)).toEqual([...PROJECTS_CHART_KEYS]);
    const data = buildProjectsDashboard(input());
    expect(Object.keys(data.kpis)).toEqual([...PROJECTS_KPI_KEYS]);
    expect(Object.keys(data.charts)).toEqual([...PROJECTS_CHART_KEYS]);
    expect(Object.keys(data.flags).sort()).toEqual([...PROJECTS_KPI_KEYS, ...PROJECTS_CHART_KEYS].sort());
  });

  it('account and output items are not available: null, never a number', () => {
    const data = buildProjectsDashboard(input());
    expect(data.kpis.activeAccounts).toBeNull();
    expect(data.kpis.outputsDelivered).toBeNull();
    expect(data.charts.hoursByAccount).toBeNull();
    expect(data.charts.hoursVsOutputs).toBeNull();
    expect(Object.keys(data.notAvailable).sort()).toEqual(['activeAccounts', 'hoursByAccount', 'hoursVsOutputs', 'outputsDelivered']);
    expect(data.flags.activeAccounts || data.flags.outputsDelivered || data.flags.hoursByAccount || data.flags.hoursVsOutputs).toBe(false);
  });

  it('Total Hours, Unassigned Hours, and the project counts', () => {
    const { kpis } = buildProjectsDashboard(input());
    expect(kpis.totalHours).toEqual({ seconds: 11 * HOUR, text: '11h', longRunningTimers: 0, subLabel: null });
    expect(kpis.unassignedHours).toEqual({ seconds: 8 * HOUR, ofSeconds: 11 * HOUR, percent: 72.7 });
    expect(kpis.activeProjects).toBe(3);
    expect(kpis.projectsBehind).toEqual({ value: 2, of: 3, percent: 66.7 });
  });

  it('percentages come from the server (percentOf, one decimal), null when there is nothing to divide by', () => {
    const projects = Array.from({ length: 2000 }, (_, i) => project(`P${i}`, 'da', { behind: i < 201 }));
    const data = buildProjectsDashboard(input({ projects }));
    // 201 of 2,000 is flagged as at least 10%... and the card says 10.1, never a rounded 10.
    expect(data.kpis.projectsBehind).toEqual({ value: 201, of: 2000, percent: 10.1 });
    const empty = buildProjectsDashboard(input({ logs: [], projects: [] }));
    expect(empty.kpis.projectsBehind.percent).toBeNull();
    expect(empty.kpis.unassignedHours.percent).toBeNull();
  });

  describe('empty groups are never dropped', () => {
    it('"No project" hours in chart 1; every bucket adds up to Total Hours', () => {
      const data = buildProjectsDashboard(input());
      const rows = data.charts.hoursByMonth.rows;
      expect(rows.find((r) => r.key === '2026-10')).toEqual({ key: '2026-10', projectSeconds: 2 * HOUR, noProjectSeconds: 0 });
      expect(rows.find((r) => r.key === '2026-11')).toEqual({ key: '2026-11', projectSeconds: 1 * HOUR, noProjectSeconds: 8 * HOUR });
      expect(rows.find((r) => r.key === '2026-12')).toEqual({ key: '2026-12', projectSeconds: null, noProjectSeconds: null });
      const sum = rows.reduce((t, r) => t + (r.projectSeconds ?? 0) + (r.noProjectSeconds ?? 0), 0);
      expect(sum).toBe(data.kpis.totalHours.seconds);
    });

    it('"No department" and "No project" in chart 3; groups add up to Total Hours', () => {
      const data = buildProjectsDashboard(input());
      expect(data.charts.hoursByDepartment).toEqual([
        { id: 'da', name: 'Alpha', label: 'Alpha', projectSeconds: 2 * HOUR, noProjectSeconds: 3 * HOUR },
        { id: 'db', name: 'Beta', label: 'Beta', projectSeconds: 0, noProjectSeconds: 1 * HOUR },
        { id: null, name: null, label: 'No department', projectSeconds: 1 * HOUR, noProjectSeconds: 4 * HOUR },
      ]);
      const sum = data.charts.hoursByDepartment.reduce((t, d) => t + d.projectSeconds + d.noProjectSeconds, 0);
      expect(sum).toBe(data.kpis.totalHours.seconds);
      const noProject = data.charts.hoursByDepartment.reduce((t, d) => t + d.noProjectSeconds, 0);
      expect(noProject).toBe(data.kpis.unassignedHours.seconds);
    });

    it('hours with no project at all still show, all in "No project"', () => {
      const data = buildProjectsDashboard(input({ logs: [log('a1', null, '2026-11-02', 5 * HOUR)], projects: [] }));
      expect(data.kpis.totalHours.seconds).toBe(5 * HOUR);
      expect(data.kpis.unassignedHours).toEqual({ seconds: 5 * HOUR, ofSeconds: 5 * HOUR, percent: 100 });
      expect(data.charts.hoursByDepartment).toEqual([{ id: 'da', name: 'Alpha', label: 'Alpha', projectSeconds: 0, noProjectSeconds: 5 * HOUR }]);
    });

    it('"No department" in Projects Behind by Department; groups add up to Active Projects', () => {
      const data = buildProjectsDashboard(input());
      expect(data.charts.projectsBehindByDepartment).toEqual([
        { id: 'da', name: 'Alpha', label: 'Alpha', behind: 1, onTrack: 1 },
        { id: null, name: null, label: 'No department', behind: 1, onTrack: 0 },
      ]);
      const sum = data.charts.projectsBehindByDepartment.reduce((t, d) => t + d.behind + d.onTrack, 0);
      expect(sum).toBe(data.kpis.activeProjects);
    });
  });

  it('Active Projects Trend: ACTIVE projects started by each bucket end; months not reached are gaps', () => {
    const rows = buildProjectsDashboard(input()).charts.activeProjectsTrend.rows;
    expect(rows.find((r) => r.key === '2026-04')).toEqual({ key: '2026-04', active: 2 });
    expect(rows.find((r) => r.key === '2026-10')).toEqual({ key: '2026-10', active: 2 });
    // November so far: P3 joined on 5 Nov. P4 starts 1 Dec: not counted. The last bucket equals the KPI.
    expect(rows.find((r) => r.key === '2026-11')).toEqual({ key: '2026-11', active: 3 });
    expect(rows.find((r) => r.key === '2026-12')).toEqual({ key: '2026-12', active: null });
  });

  it('Today: chart 1 shows the week so far, the KPIs and chart 3 only the day', () => {
    const week = ['2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20', '2026-11-21', '2026-11-22'];
    const data = buildProjectsDashboard(
      input({ kind: 'today', key: '2026-11-19', from: '2026-11-19', to: '2026-11-19', series: { bucket: 'day', keys: week } }),
    );
    expect(data.kpis.totalHours.seconds).toBe(1 * HOUR);
    expect(data.charts.hoursByMonth.rows.slice(2, 5)).toEqual([
      { key: '2026-11-18', projectSeconds: 0, noProjectSeconds: 5 * HOUR },
      { key: '2026-11-19', projectSeconds: 1 * HOUR, noProjectSeconds: 0 },
      { key: '2026-11-20', projectSeconds: null, noProjectSeconds: null },
    ]);
    expect(data.charts.hoursByDepartment).toEqual([{ id: null, name: null, label: 'No department', projectSeconds: 1 * HOUR, noProjectSeconds: 0 }]);
  });

  describe('long-running timers (shared rule, LONG_RUNNING_TIMER_HOURS)', () => {
    const running = (hours: number, extraMs = 0) => {
      const startedAt = new Date(NOW.getTime() - hours * 3_600_000 - extraMs);
      return log('a1', null, '2026-11-18', logSeconds({ startedAt, endedAt: null, durationSeconds: null }, NOW), { startedAt, endedAt: null });
    };

    it('is 10 hours', () => expect(LONG_RUNNING_TIMER_HOURS).toBe(10));

    it('exactly 10 hours running is not long-running', () => {
      const data = buildProjectsDashboard(input({ logs: [running(10)] }));
      expect(data.kpis.totalHours).toEqual({ seconds: 10 * HOUR, text: '10h', longRunningTimers: 0, subLabel: null });
      expect(data.flags.totalHours).toBe(false);
    });

    it('just over 10 hours is long-running, flagged, and still counted in the hours', () => {
      const data = buildProjectsDashboard(input({ logs: [running(10, 1000)] }));
      expect(data.kpis.totalHours).toEqual({ seconds: 10 * HOUR + 1, text: '10h', longRunningTimers: 1, subLabel: 'includes 1 long-running timer' });
      expect(data.flags.totalHours).toBe(true);
    });

    it('plural sub-label; closed rows are never long-running', () => {
      const closedLong = log('a1', null, '2026-11-17', 12 * HOUR, { startedAt: new Date('2026-11-17T00:00:00Z') });
      const data = buildProjectsDashboard(input({ logs: [running(11), running(30), closedLong] }));
      expect(data.kpis.totalHours.longRunningTimers).toBe(2);
      expect(data.kpis.totalHours.subLabel).toBe('includes 2 long-running timers');
    });

    it('only the period rows count: a long-running timer that started before Today is not in the Today number', () => {
      const week = ['2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20', '2026-11-21', '2026-11-22'];
      const today = { kind: 'today' as const, key: '2026-11-19', from: '2026-11-19', to: '2026-11-19', series: { bucket: 'day' as const, keys: week } };
      const data = buildProjectsDashboard(input({ ...today, logs: [running(15)] })); // started 18 Nov
      expect(data.kpis.totalHours).toEqual({ seconds: 0, text: '0h', longRunningTimers: 0, subLabel: null });
      expect(data.flags.totalHours).toBe(false);
    });

    it('a closed row counts its stored duration; a running row counts to now', () => {
      expect(logSeconds({ startedAt: new Date('2026-11-19T00:00:00Z'), endedAt: new Date('2026-11-19T05:00:00Z'), durationSeconds: 1234 }, NOW)).toBe(1234);
      expect(logSeconds({ startedAt: new Date('2026-11-19T05:00:00Z'), endedAt: null, durationSeconds: null }, NOW)).toBe(HOUR);
    });
  });

  describe('flag rules (PROPOSED thresholds, awaiting owner approval)', () => {
    const base: ProjectsFlagInput = {
      longRunningTimers: 0,
      totalSeconds: 100,
      unassignedSeconds: 0,
      activeProjects: 4,
      projectsBehind: 0,
      hoursByDepartment: [],
      behindByDepartment: [],
    };
    const flags = (over: Partial<ProjectsFlagInput>) => projectsFlags({ ...base, ...over });

    it('thresholds as proposed', () => {
      expect(PROJECTS_FLAG_RULES).toEqual({ unassignedAtLeastShare: 0.5, behindAtLeastShare: 0.25, departmentBehindAtLeastShare: 0.5 });
    });

    it('Unassigned Hours: 50% flagged, just under not, no hours never', () => {
      expect(flags({ unassignedSeconds: 50 }).unassignedHours).toBe(true);
      expect(flags({ unassignedSeconds: 49 }).unassignedHours).toBe(false);
      expect(flags({ totalSeconds: 0, unassignedSeconds: 0 }).unassignedHours).toBe(false);
    });

    it('Projects Behind: 1 of 4 (25%) flagged, 1 of 5 not, no active projects never', () => {
      expect(flags({ projectsBehind: 1 }).projectsBehind).toBe(true);
      expect(flags({ projectsBehind: 1, activeProjects: 5 }).projectsBehind).toBe(false);
      expect(flags({ projectsBehind: 0, activeProjects: 0 }).projectsBehind).toBe(false);
    });

    it('Hours by Department: flagged only when "No department" holds hours', () => {
      expect(flags({ hoursByDepartment: [{ id: 'da', projectSeconds: 5, noProjectSeconds: 5 }] }).hoursByDepartment).toBe(false);
      expect(flags({ hoursByDepartment: [{ id: null, projectSeconds: 0, noProjectSeconds: 1 }] }).hoursByDepartment).toBe(true);
      expect(flags({ hoursByDepartment: [{ id: null, projectSeconds: 0, noProjectSeconds: 0 }] }).hoursByDepartment).toBe(false);
    });

    it('Projects Behind by Department: a department at 50% flagged, under not', () => {
      expect(flags({ behindByDepartment: [{ behind: 1, onTrack: 1 }] }).projectsBehindByDepartment).toBe(true);
      expect(flags({ behindByDepartment: [{ behind: 1, onTrack: 2 }] }).projectsBehindByDepartment).toBe(false);
      expect(flags({ behindByDepartment: [{ behind: 0, onTrack: 0 }] }).projectsBehindByDepartment).toBe(false);
    });

    it('Total Hours: flagged by long-running timers only', () => {
      expect(flags({ longRunningTimers: 1 }).totalHours).toBe(true);
      expect(flags({ longRunningTimers: 0 }).totalHours).toBe(false);
    });

    it('cards with no rule are never flagged', () => {
      const all = flags({ longRunningTimers: 3, unassignedSeconds: 100, projectsBehind: 4 });
      for (const key of ['activeAccounts', 'activeProjects', 'outputsDelivered', 'hoursByMonth', 'hoursByAccount', 'hoursVsOutputs', 'activeProjectsTrend'] as const) {
        expect(all[key]).toBe(false);
      }
    });
  });
});
