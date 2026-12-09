import { retiredRedirectTarget, retiringInventory, withoutRetired } from '../hr-nav';
import type { HrAccess } from '../hr-api';

const base: HrAccess = { visible: true, scope: 'COMPANY', tabs: { people: true, attendance: true, assets: true }, selfService: { myAssets: true }, retireOldPages: true, retireInventory: true };
const off: HrAccess = { ...base, retireOldPages: false, retireInventory: false };
/** Main switch on, Assets switch off: the Assets tab is not live yet. */
const mainOnly: HrAccess = { ...base, tabs: { people: true, attendance: true, assets: false }, retireInventory: false };
const items = ['/dashboard', '/team', '/analytics', '/attendance/admin', '/assets', '/insights', '/users', '/attendance', '/analytics/hr'].map((href) => ({ href }));

describe('retiring the old pages', () => {
  it('switch off or access unknown: sidebar and URLs unchanged', () => {
    expect(withoutRetired(items, off)).toEqual(items);
    expect(withoutRetired(items, undefined)).toEqual(items);
    for (const p of ['/team', '/analytics', '/attendance/admin', '/assets', '/insights']) {
      expect(retiredRedirectTarget(p, '', off)).toBeNull();
      expect(retiredRedirectTarget(p, '', undefined)).toBeNull();
    }
  });

  it('switch on: the five items leave the sidebar; My attendance, Users and HR Management stay', () => {
    expect(withoutRetired(items, base).map((i) => i.href)).toEqual(['/dashboard', '/users', '/attendance', '/analytics/hr']);
  });

  it('switch on: old URLs open the matching tab or view', () => {
    expect(retiredRedirectTarget('/attendance/admin', '?tab=reviews&mode=hr', base)).toBe('/analytics/hr/attendance#requests');
    expect(retiredRedirectTarget('/attendance/admin', '?tab=attendance', base)).toBe('/analytics/hr/attendance#daily');
    expect(retiredRedirectTarget('/attendance/admin', '', base)).toBe('/analytics/hr/attendance');
    expect(retiredRedirectTarget('/attendance/reviews', '', base)).toBe('/analytics/hr/attendance#requests');
    expect(retiredRedirectTarget('/assets', '', base)).toBe('/analytics/hr/assets#register');
    expect(retiredRedirectTarget('/assets/123', '', base)).toBe('/analytics/hr/assets#register');
    expect(retiredRedirectTarget('/team', '', base)).toBe('/analytics/hr/people');
    expect(retiredRedirectTarget('/insights', '', base)).toBe('/analytics/hr');
    expect(retiredRedirectTarget('/analytics', '', base)).toBe('/analytics/hr');
  });

  it('never touches pages that stay: HR Management, My attendance, imports, payroll, teams', () => {
    for (const p of ['/analytics/hr', '/analytics/hr/people', '/attendance', '/attendance/import', '/attendance/payroll', '/teams', '/assetsx', '/my-assets']) {
      expect(retiredRedirectTarget(p, '', base)).toBeNull();
    }
  });

  it('Inventory Management stays (sidebar and URLs) until the Assets switch is on too; the other pages still retire', () => {
    expect(withoutRetired(items, mainOnly).map((i) => i.href)).toEqual(['/dashboard', '/assets', '/users', '/attendance', '/analytics/hr']);
    for (const p of ['/assets', '/assets/123']) expect(retiredRedirectTarget(p, '', mainOnly)).toBeNull();
    expect(retiredRedirectTarget('/team', '', mainOnly)).toBe('/analytics/hr/people');
    expect(retiredRedirectTarget('/attendance/admin', '', mainOnly)).toBe('/analytics/hr/attendance');
    // The HR-only "Inventory Management" sidebar link follows the same rule.
    expect(retiringInventory(mainOnly)).toBe(false);
    expect(retiringInventory(base)).toBe(true);
    expect(retiringInventory(off)).toBe(false);
    expect(retiringInventory({ ...off, retireInventory: true })).toBe(false);
    expect(retiringInventory(undefined)).toBe(false);
  });

  it('employees keep reaching their asset forms: the list and each form (emails link here), for everyone', () => {
    const employee: HrAccess = { ...base, visible: false, scope: 'NONE', tabs: { people: false, attendance: false, assets: false } };
    for (const access of [base, employee]) {
      for (const p of ['/asset-forms', '/asset-forms/', '/asset-forms/form-123', '/asset-forms/form-123/']) {
        expect(retiredRedirectTarget(p, '', access)).toBeNull();
      }
    }
  });

  it('a tab this person cannot open falls back to HR Management, or Home when they see none', () => {
    const noAssets: HrAccess = { ...base, tabs: { people: true, attendance: true, assets: false } };
    expect(retiredRedirectTarget('/assets', '', noAssets)).toBe('/analytics/hr');
    const employee: HrAccess = { ...base, visible: false, scope: 'NONE', tabs: { people: false, attendance: false, assets: false } };
    expect(retiredRedirectTarget('/insights', '', employee)).toBe('/dashboard');
    expect(retiredRedirectTarget('/team', '', employee)).toBe('/dashboard');
  });
});
