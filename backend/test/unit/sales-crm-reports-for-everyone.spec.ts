/** Sales Reports for everyone (owner, 23 Dec 2026): whose work a report may name, and what stays with Team Leads and above. */
import { SALES_CRM_REQUIREMENTS } from '../../src/modules/business/sales-crm/access/sales-crm-access.guard';
import { ReportSharesController } from '../../src/modules/business/sales-crm/dashboard/report-shares.controller';
import { workInView } from '../../src/modules/business/sales-crm/dashboard/lead-reports.service';

describe('workInView', () => {
  const person = (role: string) => ({ id: 'me', role: { name: role } });

  it.each(['EMPLOYEE', 'TEAM_LEAD', 'MANAGER'])('%s is shown only the work of the people in view and their own', (role) => {
    expect([...workInView(person(role), 'TEAM', new Set(['a', 'b']))!].sort()).toEqual(['a', 'b', 'me']);
    expect([...workInView(person(role), 'OWN', new Set())!]).toEqual(['me']);
  });

  it('keeps the past work of juniors who have left the CRM', () => {
    expect([...workInView(person('MANAGER'), 'DEPARTMENT', new Set(['a']), ['left'])!].sort()).toEqual(['a', 'left', 'me']);
  });

  it.each(['ADMIN', 'SUPER_ADMIN'])('%s is shown everyone\'s work on the leads they see, unless their scope is their own', (role) => {
    expect(workInView(person(role), 'COMPANY', new Set(['a']))).toBeNull();
    expect([...workInView(person(role), 'OWN', new Set())!]).toEqual(['me']);
  });
});

it('share links need the export action as well as Sales Reports, because they open without signing in', () => {
  const required = JSON.stringify(Reflect.getMetadata(SALES_CRM_REQUIREMENTS, ReportSharesController));
  expect(required).toContain('dashboard.reports.view');
  expect(required).toContain('dashboard.export');
});
