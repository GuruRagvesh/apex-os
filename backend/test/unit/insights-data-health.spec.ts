// Rules behind People Missing Details (dashboard 10). The dashboard itself is
// covered by insights-data-health-dashboard.spec.ts.
import {
  hasReportingLine,
  managerTextUnmatched,
  missingDetails,
} from '../../src/modules/platform/insights/data-health/data-health.definitions';

describe('data health rules', () => {
  const complete = {
    joiningDate: new Date('2025-04-01'),
    departmentId: 'd-1',
    hasReportingLine: true,
    managerTextUnmatched: false,
    hasAttendanceSetup: true,
    requiredWithoutShift: false,
    probationRecorded: true,
  };

  it('missing details: nothing for a complete person; each gap in a fixed order', () => {
    expect(missingDetails(complete)).toEqual([]);
    expect(
      missingDetails({ joiningDate: null, departmentId: null, hasReportingLine: false, managerTextUnmatched: true, hasAttendanceSetup: false, requiredWithoutShift: true, probationRecorded: false }),
    ).toEqual(['JOINING_DATE', 'DEPARTMENT', 'REPORTING_LINE', 'MANAGER_NOT_FOUND', 'SHIFT', 'ATTENDANCE_SETUP', 'PROBATION_STATUS']);
    expect(missingDetails({ ...complete, requiredWithoutShift: true })).toEqual(['SHIFT']);
    expect(missingDetails({ ...complete, probationRecorded: false })).toEqual(['PROBATION_STATUS']); // moved here from People's On Probation flag
  });

  it('typed manager text: found by employee ID, email or name, case and spaces ignored; empty text is fine', () => {
    const known = new Set(['te-001', 'boss@integration.invalid', 'asha rao']);
    expect(managerTextUnmatched([' TE-001 ', null], known)).toBe(false);
    expect(managerTextUnmatched(['Boss@Integration.invalid'], known)).toBe(false);
    expect(managerTextUnmatched(['Asha Rao'], known)).toBe(false);
    expect(managerTextUnmatched(['', '  ', null, undefined], known)).toBe(false);
    expect(managerTextUnmatched(['TE-999'], known)).toBe(true);
    expect(managerTextUnmatched(['TE-001', 'Nobody'], known)).toBe(true);
  });

  it('reporting line: own, department or company assignment, an org line, or typed text naming an active person', () => {
    const p = { id: 'u-1', departmentId: 'd-1', teamLeadName: null, reportingManager: null };
    const none = new Set<string>();
    expect(hasReportingLine(p, [], none, none)).toBe(false);
    expect(hasReportingLine(p, [{ scope: 'EMPLOYEE', role: 'MANAGER', subjectUserId: 'u-1', departmentId: null }], none, none)).toBe(true);
    expect(hasReportingLine(p, [{ scope: 'EMPLOYEE', role: 'MANAGER', subjectUserId: 'u-2', departmentId: null }], none, none)).toBe(false);
    expect(hasReportingLine(p, [{ scope: 'DEPARTMENT', role: 'TEAM_LEAD', subjectUserId: null, departmentId: 'd-1' }], none, none)).toBe(true);
    expect(hasReportingLine({ ...p, departmentId: null }, [{ scope: 'DEPARTMENT', role: 'TEAM_LEAD', subjectUserId: null, departmentId: 'd-1' }], none, none)).toBe(false);
    expect(hasReportingLine(p, [{ scope: 'COMPANY', role: 'MANAGER', subjectUserId: null, departmentId: null }], none, none)).toBe(true);
    expect(hasReportingLine(p, [{ scope: 'COMPANY', role: 'TEAM_LEAD', subjectUserId: null, departmentId: null }], none, none)).toBe(false);
    expect(hasReportingLine(p, [], new Set(['u-1']), none)).toBe(true);
    expect(hasReportingLine({ ...p, reportingManager: 'TE-001' }, [], none, new Set(['TE-001']))).toBe(true);
    expect(hasReportingLine({ ...p, reportingManager: 'Asha Rao' }, [], none, new Set(['TE-001']))).toBe(false);
  });
});
