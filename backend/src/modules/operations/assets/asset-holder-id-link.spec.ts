import { planHolderIdLinks } from './asset-holder-id-link';

const people = [
  { id: 'u1', employeeId: 'EMP-001', name: 'Asha Testname', isSystemAccount: false },
  { id: 'u2', employeeId: 'EMP-002', name: 'Ravi Demoname', isSystemAccount: false },
  { id: 'u3', employeeId: 'EMP-003', name: 'Ravi Demoname', isSystemAccount: false },
  { id: 'u4', employeeId: 'DUP-9', name: 'Kiran One', isSystemAccount: false },
  { id: 'u5', employeeId: 'DUP-9', name: 'Kiran Two', isSystemAccount: false },
  { id: 'sys', employeeId: 'SYS-1', name: 'System', isSystemAccount: true },
];

const open = (id: string, employeeId: string | null, employeeName = 'Someone', extra: Partial<{ returned: boolean; userId: string | null }> = {}) => ({
  id, employeeId, employeeName, returned: false, userId: null, ...extra,
});

describe('planHolderIdLinks (ID only)', () => {
  it('links an open, unlinked assignment whose employee ID fits exactly one person', () => {
    const plan = planHolderIdLinks([open('a1', 'EMP-001')], people);
    expect(plan.links).toEqual([{ allocationId: 'a1', userId: 'u1' }]);
    expect(plan.counts.byEmployeeId).toBe(1);
  });

  it('trims the code but keeps its case, like the staging dry run', () => {
    const plan = planHolderIdLinks([open('a1', '  EMP-001 '), open('a2', 'emp-001')], people);
    expect(plan.links.map((l) => l.allocationId)).toEqual(['a1']);
  });

  it('accepts the account id itself as the code', () => {
    expect(planHolderIdLinks([open('a1', 'u2')], people).links).toEqual([{ allocationId: 'a1', userId: 'u2' }]);
  });

  it('never links by name, even when the name is exact', () => {
    const plan = planHolderIdLinks([open('a1', null, 'Asha Testname')], people);
    expect(plan.links).toEqual([]);
    expect(plan.counts.byExactName).toBe(1);
  });

  it('counts a name that fits several people, and no match, without linking', () => {
    const plan = planHolderIdLinks([open('a1', '', 'Ravi Demoname'), open('a2', 'NOPE', 'Nobody Here')], people);
    expect(plan.links).toEqual([]);
    expect(plan.counts.nameFitsSeveral).toBe(1);
    expect(plan.counts.noMatch).toBe(1);
  });

  it('skips a code shared by two people', () => {
    const plan = planHolderIdLinks([open('a1', 'DUP-9')], people);
    expect(plan.links).toEqual([]);
    expect(plan.counts.idFitsSeveral).toBe(1);
  });

  it('ignores system accounts, returned assignments and assignments already linked', () => {
    const plan = planHolderIdLinks(
      [open('a1', 'SYS-1'), open('a2', 'EMP-001', 'x', { returned: true }), open('a3', 'EMP-001', 'x', { userId: 'u9' })],
      people,
    );
    expect(plan.links).toEqual([]);
    expect(plan.counts).toMatchObject({ openAllocations: 2, alreadyLinked: 1, openUnlinked: 1, noMatch: 1 });
  });
});
