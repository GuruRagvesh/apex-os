import { matchAllocationUser } from './asset-allocation-user-match';

const users = [
  { id: 'u-asha', employeeId: 'EMP-1', name: 'Asha Testname' },
  { id: 'u-gautam', employeeId: 'EMP-2', name: 'Gautam Samplename' },
  { id: 'u-suresh', employeeId: 'EMP-3', name: 'Suresh Demophal' },
  { id: 'u-sneha', employeeId: 'EMP-4', name: 'Sneha Fictional' },
];

describe('matchAllocationUser', () => {
  it('uses employee ids before names', () => {
    expect(matchAllocationUser({ employeeId: 'EMP-1', employeeName: 'Different Name' }, users)?.id).toBe('u-asha');
  });

  it('matches full workbook names to shorter profile names', () => {
    expect(matchAllocationUser({ employeeName: 'Asha Rani Testname' }, users)?.id).toBe('u-asha');
    expect(matchAllocationUser({ employeeName: 'Gautam Ved Sample Name' }, users)?.id).toBe('u-gautam');
  });

  it('handles a minor surname spelling difference when the first name agrees', () => {
    expect(matchAllocationUser({ employeeName: 'Suresh Demopal' }, users)?.id).toBe('u-suresh');
  });

  it('matches a unique single-name workbook entry', () => {
    expect(matchAllocationUser({ employeeName: 'Sneha' }, users)?.id).toBe('u-sneha');
  });

  it('refuses ambiguous display names', () => {
    const duplicateUsers = [...users, { id: 'u-sneha-2', employeeId: 'EMP-5', name: 'Sneha Placeholder' }];
    expect(matchAllocationUser({ employeeName: 'Sneha' }, duplicateUsers)).toBeNull();
  });

  it('uses a matching company email to resolve duplicate full names', () => {
    const duplicateUsers = [
      { id: 'u-hr', employeeId: 'EMP-5', name: 'Hema Testname', email: 'hr@example.com' },
      { id: 'u-hema', employeeId: 'EMP-6', name: 'Hema Testname', email: 'hema.testname@example.com' },
    ];
    expect(matchAllocationUser({ employeeName: 'Hema Testname' }, duplicateUsers)?.id).toBe('u-hema');
  });

  it('does not treat availability labels as employees', () => {
    expect(matchAllocationUser({ employeeName: 'Available' }, users)).toBeNull();
  });
});
