import { TEAM_HREF, WP_BASE, allowedWpTabs, workNavItems, wpRedirectTarget, wpTabForPath } from '../work-nav';
import type { WorkAccess } from '../work-api';
import { retiredRedirectTarget } from '@/components/hr-management/hr-nav';
import type { HrAccess } from '@/components/hr-management/hr-api';

const OFF: WorkAccess = {
  workProductivity: { visible: false, scope: 'COMPANY', tabs: { tickets: false, workday: false, productivity: false } },
  team: { visible: false, scope: 'COMPANY' },
};
const ON: WorkAccess = {
  workProductivity: { visible: true, scope: 'COMPANY', tabs: { tickets: true, workday: true, productivity: true } },
  team: { visible: true, scope: 'COMPANY' },
};

describe('Work and Productivity and Team nav: switches off means the sidebar is unchanged', () => {
  it.each([['access unknown', undefined], ['access failed', null], ['all off', OFF]])('%s: no items, no tabs, no redirect', (_l, access) => {
    expect(workNavItems(access)).toEqual([]);
    expect(allowedWpTabs(access)).toEqual([]);
    expect(wpRedirectTarget(WP_BASE, access)).toBeNull();
  });

  it('an employee (scope NONE) gets nothing even with the switches on', () => {
    const employee: WorkAccess = { workProductivity: { ...OFF.workProductivity, scope: 'NONE' }, team: { visible: false, scope: 'NONE' } };
    expect(workNavItems(employee)).toEqual([]);
  });
});

describe('switches on', () => {
  it('shows Work and Productivity, then Team', () => {
    expect(workNavItems(ON).map((i) => [i.label, i.href])).toEqual([
      ['Work and Productivity', WP_BASE],
      ['Team', TEAM_HREF],
    ]);
  });

  it('Team alone (an HR user: Team yes, W&P no)', () => {
    expect(workNavItems({ ...OFF, team: { visible: true, scope: 'COMPANY' } }).map((i) => i.label)).toEqual(['Team']);
  });

  it('the index and switched-off tabs go to the first allowed tab', () => {
    const ticketsOff: WorkAccess = { ...ON, workProductivity: { ...ON.workProductivity, tabs: { tickets: false, workday: true, productivity: true } } };
    expect(wpRedirectTarget(WP_BASE, ON)).toBe('/analytics/work/tickets');
    expect(wpRedirectTarget('/analytics/work/tickets', ticketsOff)).toBe('/analytics/work/workday');
    expect(wpRedirectTarget('/analytics/work/productivity', ON)).toBeNull();
    expect(allowedWpTabs(ticketsOff).map((t) => t.key)).toEqual(['workday', 'productivity']);
  });

  it('reads the tab from the path', () => {
    expect(wpTabForPath('/analytics/work/workday')).toBe('workday');
    expect(wpTabForPath('/analytics/work')).toBeNull();
    expect(wpTabForPath('/analytics/workday')).toBeNull();
  });
});

describe('the HR retirement redirect leaves the new pages alone', () => {
  it('/analytics/work and /analytics/team are not retired pages', () => {
    const hrOn: HrAccess = { visible: true, scope: 'COMPANY', tabs: { people: true, attendance: true, assets: true }, selfService: { myAssets: true }, retireOldPages: true };
    for (const path of ['/analytics/work', '/analytics/work/tickets', '/analytics/team']) expect(retiredRedirectTarget(path, '', hrOn)).toBeNull();
  });
});
