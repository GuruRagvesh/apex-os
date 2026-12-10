import { HierarchyApprovalService } from '../../src/common/services/hierarchy-approval.service';
import { hierarchyPrismaDouble } from '../helpers/hierarchy-prisma-double';

/**
 * Who approves a meeting (owner, 9 Dec 2026):
 * - each person in it brings their own first approver: their Team Lead from Teams (any role),
 *   else their Department Head, else a Manager, then Admin, then Super Admin;
 * - a Team Lead, Manager or Admin in the meeting who is above the organizer is asked too;
 * - only Team Leads and above approve, only someone above the organizer, never the organizer;
 * - someone who leads a team counts as a Team Lead for their own meetings.
 * Everyone listed is asked; the first decision counts. Invented names only.
 */
const person = (id: string, role: string, departmentId: string | null, teamLeadId?: string) => ({
  id, name: id, role: { name: role }, departmentId, isActive: true,
  teamMemberships: teamLeadId ? [{ team: { teamLeadId } }] : [],
});

// Research: lead "sage" (a Super Admin) leads the team; "hana" heads the department.
// Content: "cara" (a Manager) leads the team and heads the department.
// Sales: "tess" (a Team Lead) leads the team; "hana" heads it too.
const company = () => [
  person('ivy', 'INTERN', 'research', 'sage'),
  person('ian', 'INTERN', 'research', 'sage'),
  person('sage', 'SUPER_ADMIN', 'research', 'sage'),
  person('hana', 'MANAGER', 'ops', 'hana'),
  person('max', 'EMPLOYEE', 'content', 'cara'),
  person('cara', 'MANAGER', 'content', 'cara'),
  person('sam', 'EMPLOYEE', 'sales', 'tess'),
  person('sid', 'EMPLOYEE', 'sales', 'tess'),
  person('tess', 'TEAM_LEAD', 'sales', 'tess'),
  person('tom', 'TEAM_LEAD', 'sales', 'tom'),
  person('ada', 'ADMIN', null),
  person('sue', 'SUPER_ADMIN', null),
];
const heads = [
  { departmentId: 'research', managerId: 'hana' },
  { departmentId: 'sales', managerId: 'hana' },
  { departmentId: 'content', managerId: 'cara' },
];
const build = (people = company(), leaveToday: string[] = []) =>
  new HierarchyApprovalService(hierarchyPrismaDouble(people, { heads, leaveToday }));
const ids = (list: Array<{ id: string }>) => list.map((c) => c.id);

describe('HierarchyApprovalService.resolveMeetingApprovers', () => {
  it('same team → their Team Lead only, even when the lead is a Super Admin', async () => {
    expect(ids(await build().resolveMeetingApprovers('ivy', []))).toEqual(['sage']);
    expect(ids(await build().resolveMeetingApprovers('ivy', ['ian']))).toEqual(['sage']);
  });

  it('two departments → each one\'s Team Lead', async () => {
    expect(ids(await build().resolveMeetingApprovers('ivy', ['max'])).sort()).toEqual(['cara', 'sage']);
  });

  it('a Manager or Admin in the meeting is asked too', async () => {
    expect(ids(await build().resolveMeetingApprovers('ivy', ['hana'])).sort()).toEqual(['hana', 'sage']);
    expect(ids(await build().resolveMeetingApprovers('sam', ['ada'])).sort()).toEqual(['ada', 'tess']);
  });

  it('an employee is never an approver, even above an intern', async () => {
    expect(ids(await build().resolveMeetingApprovers('ivy', ['max']))).not.toContain('max');
  });

  it('their Team Lead in the meeting → just the Team Lead', async () => {
    expect(ids(await build().resolveMeetingApprovers('sam', ['tess']))).toEqual(['tess']);
    expect(ids(await build().resolveMeetingApprovers('sam', ['sid']))).toEqual(['tess']);
  });

  it('Team Leads with their Manager → the Manager', async () => {
    expect(ids(await build().resolveMeetingApprovers('tess', ['tom', 'hana']))).toEqual(['hana']);
  });

  it("a team lead's own meeting goes to their Department Head, whatever their account role", async () => {
    expect(ids(await build().resolveMeetingApprovers('tess', []))).toEqual(['hana']);
    expect(ids(await build().resolveMeetingApprovers('sage', []))).toEqual(['hana']);
    expect(ids(await build().resolveMeetingApprovers('sage', ['ivy']))).toEqual(['hana']);
  });

  it('a Manager goes to Admin; a Super Admin who leads no team to another Super Admin', async () => {
    expect(ids(await build().resolveMeetingApprovers('cara', ['max']))).toEqual(['ada']);
    expect(ids(await build().resolveMeetingApprovers('sue', []))).toEqual(['sage']);
  });

  it('skips a Team Lead on leave today for the next one in line', async () => {
    expect(ids(await build(company(), ['tess']).resolveMeetingApprovers('sam', []))).toEqual(['hana']);
  });

  it('never lists the organizer', async () => {
    for (const organizer of ['ivy', 'sage', 'cara', 'tess', 'ada', 'sue']) {
      expect(ids(await build().resolveMeetingApprovers(organizer, ['ivy', 'max', 'hana']))).not.toContain(organizer);
    }
  });
});

describe('HierarchyApprovalService.canApproveMeetingOf (approvers picked by hand)', () => {
  it('allows a Team Lead or above who is above the organizer', async () => {
    const svc = build();
    expect(await svc.canApproveMeetingOf('sam', 'tess')).toBe(true);
    expect(await svc.canApproveMeetingOf('sam', 'hana')).toBe(true);
    expect(await svc.canApproveMeetingOf('sage', 'hana')).toBe(true);
  });

  it('refuses the organizer, peers, employees and people below', async () => {
    const svc = build();
    expect(await svc.canApproveMeetingOf('sam', 'sam')).toBe(false);
    expect(await svc.canApproveMeetingOf('ivy', 'max')).toBe(false);
    expect(await svc.canApproveMeetingOf('tess', 'tom')).toBe(false);
    expect(await svc.canApproveMeetingOf('hana', 'tess')).toBe(false);
  });
});
