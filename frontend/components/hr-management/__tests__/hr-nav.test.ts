import {
  HR_BASE,
  allowedTabs,
  hrManagementNavItem,
  hrRedirectTarget,
  splitSelfService,
  tabForPath,
} from '../hr-nav';
import type { HrAccess } from '../hr-api';

const OFF: HrAccess = {
  visible: false,
  scope: 'COMPANY',
  tabs: { people: false, attendance: false, assets: false },
  selfService: { myAssets: false },
};
const ON: HrAccess = {
  visible: true,
  scope: 'COMPANY',
  tabs: { people: true, attendance: true, assets: true },
  selfService: { myAssets: true },
};
const MAIN = [
  { href: '/dashboard', label: 'Home' },
  { href: '/attendance', label: 'My Attendance' },
  { href: '/leave', label: 'Leave' },
];

describe('HR Management nav: switches off means the sidebar is unchanged', () => {
  it.each([['access unknown', undefined], ['access failed', null], ['all off', OFF]])('%s: no item, no tabs, Main unchanged', (_label, access) => {
    expect(hrManagementNavItem(access)).toBeNull();
    expect(allowedTabs(access)).toEqual([]);
    expect(hrRedirectTarget('/analytics/hr', access)).toBeNull();
    const split = splitSelfService(MAIN, access);
    expect(split.main).toBe(MAIN);
    expect(split.selfService).toEqual([]);
  });

  it('an employee with everything on still gets no HR Management item', () => {
    const employee: HrAccess = { ...OFF, scope: 'NONE', selfService: { myAssets: true } };
    expect(hrManagementNavItem(employee)).toBeNull();
    expect(splitSelfService(MAIN, employee).selfService.map((i) => i.href)).toEqual(['/attendance', '/my-assets']);
  });
});

describe('HR Management nav: switches on', () => {
  it('shows HR Management pointing at the area', () => {
    expect(hrManagementNavItem(ON)).toMatchObject({ href: HR_BASE, label: 'HR Management' });
  });

  it('lists only the tabs switched on, in order', () => {
    expect(allowedTabs({ ...ON, tabs: { people: false, attendance: true, assets: true } }).map((t) => t.key)).toEqual(['attendance', 'assets']);
  });

  it('My assets on: My attendance moves from Main into Self-service, same item', () => {
    const split = splitSelfService(MAIN, ON);
    expect(split.main.map((i) => i.href)).toEqual(['/dashboard', '/leave']);
    expect(split.selfService[0]).toBe(MAIN[1]);
    expect(split.selfService.map((i) => i.label)).toEqual(['My Attendance', 'Request to HR']);
  });
});

describe('HR Management nav: addresses', () => {
  it('finds the tab of a path', () => {
    expect(tabForPath('/analytics/hr/people')).toBe('people');
    expect(tabForPath('/analytics/hr/attendance/daily')).toBe('attendance');
    expect(tabForPath('/analytics/hr')).toBeNull();
    expect(tabForPath('/analytics/hr/peoplex')).toBeNull();
    expect(tabForPath('/analytics')).toBeNull();
  });

  it('/analytics/hr goes to the first allowed tab; an allowed tab stays', () => {
    expect(hrRedirectTarget('/analytics/hr', ON)).toBe('/analytics/hr/people');
    expect(hrRedirectTarget('/analytics/hr/assets', ON)).toBeNull();
  });

  it('a tab switched off goes to the first allowed one', () => {
    const access = { ...ON, tabs: { people: false, attendance: true, assets: false } };
    expect(hrRedirectTarget('/analytics/hr/people', access)).toBe('/analytics/hr/attendance');
  });
});
