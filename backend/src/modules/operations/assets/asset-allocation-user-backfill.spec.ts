import { planAllocationUserBackfill } from './asset-allocation-user-backfill';

const users = [
  { id: 'u-1', employeeId: 'EMP-001', name: 'Asha Testname', email: 'asha@integration.invalid' },
  { id: 'u-2', employeeId: 'EMP-002', name: 'Ravi Samplename', email: 'ravi@integration.invalid' },
  { id: 'u-3', employeeId: 'EMP-003', name: 'Ravi Samplename', email: 'ravi.s@integration.invalid' },
];

describe('planAllocationUserBackfill', () => {
  it('counts already linked, by id, by name, ambiguous and no match, split by open and returned', () => {
    const plan = planAllocationUserBackfill(
      [
        { id: 'a-1', userId: 'u-1', employeeId: null, employeeName: 'Asha Testname', returned: false },
        { id: 'a-2', userId: null, employeeId: 'EMP-002', employeeName: 'Whatever', returned: false },
        { id: 'a-3', userId: null, employeeId: 'u-1', employeeName: 'Asha', returned: true },
        { id: 'a-4', userId: null, employeeId: null, employeeName: 'Asha Testname', returned: true },
        { id: 'a-5', userId: null, employeeId: null, employeeName: 'Ravi Samplename', returned: false },
        { id: 'a-6', userId: null, employeeId: null, employeeName: 'Nobody Known', returned: false },
      ],
      users,
    );

    expect(plan.total).toEqual({ all: 6, open: 4, returned: 2 });
    expect(plan.alreadyLinked).toEqual({ all: 1, open: 1, returned: 0 });
    expect(plan.byId).toEqual({ all: 2, open: 1, returned: 1 });
    expect(plan.byName).toEqual({ all: 1, open: 0, returned: 1 });
    expect(plan.ambiguousName).toEqual({ all: 1, open: 1, returned: 0 });
    expect(plan.noMatch).toEqual({ all: 1, open: 1, returned: 0 });
    expect(plan.wouldLink).toEqual({ all: 3, open: 1, returned: 2 });
  });

  it('never returns ids, names or emails, only counts', () => {
    const plan = planAllocationUserBackfill(
      [{ id: 'a-9', userId: null, employeeId: null, employeeName: 'Asha Testname', returned: false }],
      users,
    );
    const text = JSON.stringify(plan);
    expect(text).not.toMatch(/Asha|u-1|a-9|integration\.invalid|EMP-/);
  });

  it('treats an employee id that two accounts share as a name match, not an id match', () => {
    const plan = planAllocationUserBackfill(
      [{ id: 'a-1', userId: null, employeeId: 'DUP', employeeName: 'Asha Testname', returned: false }],
      [
        { id: 'u-1', employeeId: 'DUP', name: 'Asha Testname', email: null },
        { id: 'u-9', employeeId: 'DUP', name: 'Other Person', email: null },
      ],
    );
    expect(plan.byId.all).toBe(0);
    expect(plan.byName.all).toBe(1);
  });
});
