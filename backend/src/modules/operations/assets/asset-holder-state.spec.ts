import { resolveHolder } from './asset-holder-state';

const users = [
  { id: 'u1', employeeId: 'EMP-001', name: 'Asha Testname' },
  { id: 'u2', employeeId: 'EMP-002', name: 'Ravi Demoname' },
  { id: 'u3', employeeId: 'EMP-003', name: 'Ravi Demoname' },
];

describe('resolveHolder', () => {
  it('a holder HR confirmed (userId) wins over everything else', () => {
    expect(resolveHolder({ userId: 'u2', employeeId: 'EMP-001', employeeName: 'Asha Testname' }, users))
      .toEqual({ userId: 'u2', state: 'CONFIRMED' });
  });

  it('keeps a confirmed holder even when that account is outside the list', () => {
    expect(resolveHolder({ userId: 'gone', employeeId: null, employeeName: 'x' }, users)).toEqual({ userId: 'gone', state: 'CONFIRMED' });
  });

  it('an employee ID that fits exactly one person is an ID match', () => {
    expect(resolveHolder({ userId: null, employeeId: ' EMP-001 ', employeeName: 'Someone Else' }, users))
      .toEqual({ userId: 'u1', state: 'ID_MATCH' });
  });

  it('a clear name match is only a suggestion', () => {
    expect(resolveHolder({ userId: null, employeeId: null, employeeName: 'Asha Testname' }, users))
      .toEqual({ userId: 'u1', state: 'NAME_SUGGESTED' });
  });

  it('a name that fits several people, or nobody, is not confirmed', () => {
    expect(resolveHolder({ userId: null, employeeId: '', employeeName: 'Ravi Demoname' }, users)).toEqual({ userId: null, state: 'NOT_CONFIRMED' });
    expect(resolveHolder({ userId: null, employeeId: 'NOPE', employeeName: 'Nobody Here' }, users)).toEqual({ userId: null, state: 'NOT_CONFIRMED' });
  });
});
