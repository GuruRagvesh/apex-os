import { narrowToReporting, reportingLeadWhere, reportingPeopleWhere } from '../../src/common/services/sales-access.service';

/**
 * Reporting hierarchy (user decision 2026-12-09) for dashboards, Analytics and Reports: a person sees their own work and that of people in a
 * more junior role, never a peer or a senior. The role levels are Super Admin 0, Admin 1, Manager 2, Team Lead 3, Employee 4.
 */
const person = (id: string, level: number) => ({ id, level });
const PEOPLE = [
  person('guru', 0), person('pavan', 1), person('tejas', 2), person('krunal', 2), person('sumedh', 3),
  person('mitali', 4), person('vaishnavi', 4), person('harshal', 4), person('sushant', 4),
];
/** Evaluates reportingPeopleWhere against the people above (the only operators it uses: id equality and role.level gt). */
const visibleTo = (viewer: { id: string; level: number }) => {
  const where: any = reportingPeopleWhere({ id: viewer.id, role: { level: viewer.level } });
  return PEOPLE.filter((p) => where.OR.some((c: any) => (c.id ? c.id === p.id : p.level > c.role.level.gt))).map((p) => p.id);
};
const by = (id: string) => PEOPLE.find((p) => p.id === id)!;

describe('reporting hierarchy', () => {
  it('Super Admin sees everyone', () => {
    expect(visibleTo(by('guru'))).toEqual(PEOPLE.map((p) => p.id));
  });
  it('Admin sees Managers, Team Leads and Employees, not the Super Admin', () => {
    expect(visibleTo(by('pavan'))).toEqual(['pavan', 'tejas', 'krunal', 'sumedh', 'mitali', 'vaishnavi', 'harshal', 'sushant']);
  });
  it('a Manager never sees the other Manager, the Admin or the Super Admin', () => {
    expect(visibleTo(by('tejas'))).not.toEqual(expect.arrayContaining(['krunal']));
    expect(visibleTo(by('tejas'))).toEqual(['tejas', 'sumedh', 'mitali', 'vaishnavi', 'harshal', 'sushant']);
    expect(visibleTo(by('krunal'))).not.toContain('tejas');
  });
  it('a Team Lead never sees their Manager', () => {
    expect(visibleTo(by('sumedh'))).toEqual(['sumedh', 'mitali', 'vaishnavi', 'harshal', 'sushant']);
  });
  it('lead scope keeps own and unowned leads and those of more junior people, inside the existing scope', () => {
    const viewer = { id: 'sumedh', role: { level: 3 } };
    expect(reportingLeadWhere(viewer)).toEqual({ OR: [{ ownerId: 'sumedh' }, { ownerId: null }, { owner: { role: { level: { gt: 3 } } } }] });
    expect(narrowToReporting({ ownerId: { in: ['a'] } }, viewer)).toEqual({ AND: [{ ownerId: { in: ['a'] } }, reportingLeadWhere(viewer)] });
    expect(narrowToReporting({}, viewer)).toEqual(reportingLeadWhere(viewer));
  });
  it('a "no records" scope stays empty, and a caller without a role level keeps the entitlement scope unchanged', () => {
    const none = { id: { in: [] } };
    expect(narrowToReporting(none, { id: 'x', role: { level: 2 } })).toBe(none);
    expect(narrowToReporting({ ownerId: 'x' }, { id: 'x' })).toEqual({ ownerId: 'x' });
  });
});

describe('peer teams (a Manager never sees another Manager\'s people)', () => {
  const { peerTeamMembers } = jest.requireActual('../../src/common/services/sales-access.service');
  const p = (id: string, name: string, level: number, reportingManager: string | null = null) => ({ id, name, level, reportingManager });
  const people = [
    p('guru', 'Guru T', 0), p('pavan', 'Pavan L', 1), p('tejas', 'Tejas K', 2, 'Pavan L'), p('krunal', 'Krunal M', 2, 'Pavan L'),
    p('sumedh', 'Sumedh S', 3, 'Tejas K'), p('harshal', 'Harshal T', 4, 'Sumedh S'), p('ajay', 'Ajay S', 4, 'Krunal M'),
    p('vaishnavi', 'Vaishnavi', 4, 'Krunal M'), p('mitali', 'Mitali K', 4), p('direct', 'Direct To Pavan', 4, 'Pavan L'),
  ];
  it('Tejas does not see Ajay or Vaishnavi (they report to Krunal); he keeps his own line and everyone without one', () => {
    expect(peerTeamMembers({ id: 'tejas', level: 2 }, people).sort()).toEqual(['ajay', 'vaishnavi']);
  });
  it('Krunal does not see Sumedh or Harshal (Tejas\'s line)', () => {
    expect(peerTeamMembers({ id: 'krunal', level: 2 }, people).sort()).toEqual(['harshal', 'sumedh']);
  });
  it('the Admin, the Super Admin and a Team Lead lose nobody (a Team Lead sees whoever their CRM access covers)', () => {
    expect(peerTeamMembers({ id: 'sumedh', level: 3 }, people)).toEqual([]);
    expect(peerTeamMembers({ id: 'pavan', level: 1 }, people)).toEqual([]);
    expect(peerTeamMembers({ id: 'guru', level: 0 }, people)).toEqual([]);
  });
  it('the members of a Manager\'s own CRM department are their team, whatever manager the HR profile names (owner 2026-12-19)', () => {
    const inDepartment = (person: any, crmDepartmentId: string) => ({ ...person, crmDepartmentId });
    const team = [
      inDepartment(p('tara', 'Tara K', 2, 'Prem L'), 'sales'), inDepartment(p('kabir', 'Kabir M', 2, 'Prem L'), 'training'), p('prem', 'Prem L', 1),
      inDepartment(p('sumedh', 'Sumedh S', 3), 'sales'), inDepartment(p('harshal', 'Harshal T', 4, 'Sumedh S'), 'sales'), inDepartment(p('mitali', 'Mitali K', 4), 'sales'),
      inDepartment(p('sana', 'Sana P', 4, 'Kabir M'), 'sales'), inDepartment(p('soham', 'Soham G', 4, 'Arun P'), 'sales'),
      inDepartment(p('vidya', 'Vidya', 4, 'Kabir M'), 'training'), p('amit', 'Amit S', 4, 'Kabir M'),
    ];
    expect(peerTeamMembers({ id: 'tara', level: 2 }, team).sort()).toEqual(['amit', 'vidya']);
    expect(peerTeamMembers({ id: 'kabir', level: 2 }, team)).toEqual([]);
    // Two Managers in one CRM department: the reporting line decides again, so neither sees the other's people.
    const shared = team.map((person) => (person.id === 'kabir' ? { ...person, crmDepartmentId: 'sales' } : person));
    expect(peerTeamMembers({ id: 'tara', level: 2 }, shared).sort()).toEqual(['amit', 'sana', 'vidya']);
  });
  it('only an active CRM membership gives a person a CRM department', async () => {
    const { peerTeamUserIds } = jest.requireActual('../../src/common/services/sales-access.service');
    const row = (id: string, name: string, level: number, reportingManager: string | null, departmentId: string, state = 'ACTIVE') => ({ id, name, reportingManager, role: { level }, salesCrmMember: { state, departmentId } });
    const world = (state: string) => ({ user: { findMany: async () => [row('tara', 'Tara K', 2, null, 'sales'), row('kabir', 'Kabir M', 2, null, 'training'), row('sana', 'Sana P', 4, 'Kabir M', 'sales', state)] } });
    expect(await peerTeamUserIds(world('ACTIVE'), { id: 'tara', role: { level: 2 } })).toEqual([]);
    expect(await peerTeamUserIds(world('REMOVED'), { id: 'tara', role: { level: 2 } })).toEqual(['sana']);
  });
  it('a reporting loop or an ambiguous name stops the walk', () => {
    const loop = [p('a', 'A', 4, 'B'), p('b', 'B', 4, 'A'), p('x', 'X', 4, 'Twin'), p('t1', 'Twin', 2), p('t2', 'Twin', 2)];
    expect(peerTeamMembers({ id: 'm', level: 2 }, loop)).toEqual([]);
  });
  it('peer-team owners are removed from the lead scope; unowned leads stay', () => {
    const { narrowToReporting: narrow } = jest.requireActual('../../src/common/services/sales-access.service');
    const where = narrow({}, { id: 'tejas', role: { level: 2 } }, ['ajay']);
    expect(where.AND).toContainEqual({ OR: [{ ownerId: null }, { ownerId: { notIn: ['ajay'] } }] });
  });
});
