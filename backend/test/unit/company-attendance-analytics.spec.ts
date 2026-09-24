import {
  dataQuality,
  departmentBreakdown,
  eligibility,
  employeeAnalytics,
  median,
  presenceMinutes,
  rate,
  summarise,
  timeMetrics,
  trend,
  weekBucket,
  type AnalyticsDayRow,
  type AnalyticsEmployee,
} from '../../src/modules/platform/attendance/analytics/company-attendance-analytics';

/**
 * Company Attendance Analytics: the denominators, and what they refuse to count.
 *
 * FIXTURES AVOID EVERY PRODUCTION DEFAULT. Punches at 10:17 and 19:29, giving
 * 552 minutes of presence against 511 of effective work and 41 of break --
 * three distinct numbers, because 552 - 41 is exactly 511 and a function
 * returning the wrong one of the three is otherwise indistinguishable. A joiner
 * dated the 10th, a leaver dated the 18th, and an employee with no joining date
 * at all, because the denominator bugs this suite exists to catch only appear
 * at those edges.
 *
 * The rule under test throughout: a day nobody could have attended is not an
 * absence, and a day nobody has evaluated is not an absence either.
 */

const IST = (iso: string) => {
  const at = new Date(iso);
  return at.getUTCHours() * 60 + at.getUTCMinutes() + 330;
};

/** 2026-08: the 10 elapsed working days this suite measures against. */
const WORKING = [
  '2026-08-03', '2026-08-04', '2026-08-05', '2026-08-06', '2026-08-07',
  '2026-08-10', '2026-08-11', '2026-08-12', '2026-08-13', '2026-08-14',
];

const employee = (over: Partial<AnalyticsEmployee> = {}): AnalyticsEmployee => ({
  id: 'emp-a',
  name: 'Asha Rao',
  employeeId: 'TE-0412',
  departmentId: 'dept-platform',
  departmentName: 'Platform',
  managerLabel: 'TE-0100',
  category: 'REGULAR_EMPLOYEE',
  shiftId: 'shift-regular',
  joiningDate: '2023-11-09',
  lastWorkingDate: null,
  attendanceRequired: true,
  ...over,
});

const day = (over: Partial<AnalyticsDayRow> = {}): AnalyticsDayRow => ({
  userId: 'emp-a',
  businessDate: '2026-08-11',
  status: 'PRESENT',
  evaluationState: 'CALCULATED',
  punchInAt: '2026-08-11T04:47:00.000Z', // 10:17 IST
  punchOutAt: '2026-08-11T13:59:00.000Z', // 19:29 IST
  workedMinutes: 511,
  breakMinutes: 41,
  lateMinutes: 0,
  leaveDeducted: 0,
  lwpDeducted: 0,
  exceptionFlags: [],
  locked: false,
  regularized: false,
  ...over,
});

// ════════════════════════════════════════════════════════════════════════════
describe('office presence is punch out minus punch in', () => {
  it('1. 10:17 TO 19:29 IS 9h12m — 552 MINUTES, not 511 and not 8h31m', () => {
    expect(presenceMinutes(day())).toBe(552);
  });

  it('2. BREAK IS NOT SUBTRACTED FROM PRESENCE', () => {
    const d = day({ breakMinutes: 41 });
    expect(presenceMinutes(d)).toBe(552);
    // 552 - 41 = 511, which is also the effective-work figure. If presence
    // ever returned that, nothing but this assertion would notice.
    expect(presenceMinutes(d)).not.toBe(d.workedMinutes);
    expect(presenceMinutes(d)).not.toBe(552 - d.breakMinutes);
  });

  it('3. a half-punched day has no presence, and is not zero', () => {
    expect(presenceMinutes(day({ punchOutAt: null }))).toBeNull();
    expect(presenceMinutes(day({ punchInAt: null }))).toBeNull();
  });

  it('4. effective work is reported from its own stored field, never derived', () => {
    const rows = employeeAnalytics(employee(), [day()], ['2026-08-11'], IST);
    expect(rows.averageOfficePresenceMinutes).toBe(552);
    expect(rows.averageEffectiveWorkMinutes).toBe(511);
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('a percentage with nothing to measure is null, never zero', () => {
  it('5. an empty denominator produces null', () => {
    expect(rate(0, 0)).toBeNull();
    expect(rate(3, 0)).toBeNull();
  });

  it('6. a real rate is rounded to two places', () => {
    expect(rate(5, 7)).toBe(71.43);
    expect(rate(7, 7)).toBe(100);
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('eligibility: days nobody could have attended', () => {
  it('7. DAYS BEFORE JOINING ARE NOT ELIGIBLE', () => {
    const elig = eligibility(employee({ joiningDate: '2026-08-10' }), WORKING);
    expect(elig.dates).toEqual(['2026-08-10', '2026-08-11', '2026-08-12', '2026-08-13', '2026-08-14']);
    expect(elig.dates).not.toContain('2026-08-03');
  });

  it('8. DAYS AFTER LEAVING ARE NOT ELIGIBLE', () => {
    const elig = eligibility(
      employee({ joiningDate: '2023-11-09', lastWorkingDate: '2026-08-06' }),
      WORKING,
    );
    expect(elig.dates).toEqual(['2026-08-03', '2026-08-04', '2026-08-05', '2026-08-06']);
    expect(elig.dates).not.toContain('2026-08-07');
  });

  it('9. A MISSING JOINING DATE IS UNRESOLVED, NOT EMPLOYED SINCE ALWAYS', () => {
    const elig = eligibility(employee({ joiningDate: null }), WORKING);
    expect(elig.employmentUnresolved).toBe(true);
    expect(elig.dates).toEqual([]);
    // The failure this prevents: ten eligible days and ten absences against
    // somebody whose record simply has a blank field.
    expect(elig.dates.length).not.toBe(WORKING.length);
  });

  it('10. an exempt employee is not applicable, and is not unresolved either', () => {
    const elig = eligibility(employee({ attendanceRequired: false }), WORKING);
    expect(elig.notApplicable).toBe(true);
    expect(elig.employmentUnresolved).toBe(false);
    expect(elig.dates).toEqual([]);
  });

  it('11. a leaver who left before the range has no eligible days at all', () => {
    const elig = eligibility(employee({ lastWorkingDate: '2026-07-31' }), WORKING);
    expect(elig.dates).toEqual([]);
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('one employee: the brief’s own fixture', () => {
  // Joined the 10th. Five on time, one late, one approved leave -> 7 eligible.
  const JOINER = employee({ id: 'emp-a', joiningDate: '2026-08-10' });
  const joinerDays: AnalyticsDayRow[] = [
    day({ businessDate: '2026-08-10' }),
    day({ businessDate: '2026-08-11' }),
    day({ businessDate: '2026-08-12' }),
    day({ businessDate: '2026-08-13' }),
    day({ businessDate: '2026-08-14' }),
  ];
  const WORKING_7 = [...WORKING, '2026-08-17', '2026-08-18'];

  it('12. eligible days start at the joining date, not at the range', () => {
    const row = employeeAnalytics(JOINER, joinerDays, WORKING_7, IST);
    expect(row.eligibleDays).toBe(7);
  });

  it('13. APPROVED LEAVE LEAVES THE ATTENDANCE DENOMINATOR', () => {
    const withLeave = [
      ...joinerDays,
      day({ businessDate: '2026-08-17', status: 'LEAVE', punchInAt: null, punchOutAt: null, leaveDeducted: 1 }),
    ];
    const row = employeeAnalytics(JOINER, withLeave, WORKING_7, IST);
    expect(row.eligibleDays).toBe(7);
    // Seven eligible, one on sanctioned leave: six days they could attend.
    expect(row.attendanceDenominator).toBe(6);
    expect(row.leaveDays).toBe(1);
  });

  it('14. UNPAID LEAVE STAYS IN THE DENOMINATOR', () => {
    const withLwp = [
      ...joinerDays,
      day({ businessDate: '2026-08-17', status: 'LWP', punchInAt: null, punchOutAt: null, lwpDeducted: 1 }),
    ];
    const row = employeeAnalytics(JOINER, withLwp, WORKING_7, IST);
    // LWP is an absence from work, not a sanctioned day off. Removing it would
    // flatter the figure by hiding exactly what it is meant to report.
    expect(row.attendanceDenominator).toBe(7);
    expect(row.lwpDays).toBe(1);
  });

  it('15. FIVE ON TIME AND ONE LATE ARE COUNTED APART', () => {
    const withLate = [
      ...joinerDays,
      day({ businessDate: '2026-08-17', status: 'LATE', lateMinutes: 23 }),
    ];
    const row = employeeAnalytics(JOINER, withLate, WORKING_7, IST);
    expect(row.onTimeDays).toBe(5);
    expect(row.lateDays).toBe(1);
    // A late arrival is still an attended day, counted once as presence and
    // once as lateness -- never as an absence.
    expect(row.presentDays).toBe(6);
    expect(row.absentDays).toBe(0);
  });

  it('16. ON-TIME PERCENT IS MEASURED OVER ARRIVALS, not over eligible days', () => {
    const withLate = [
      ...joinerDays,
      day({ businessDate: '2026-08-17', status: 'LATE', lateMinutes: 23 }),
    ];
    const row = employeeAnalytics(JOINER, withLate, WORKING_7, IST);
    // Six arrivals, five on time. Measuring against the seven eligible days
    // would report 71% and read as lateness on a day nobody even worked.
    expect(row.onTimePercent).toBe(83.33);
    expect(row.onTimePercent).not.toBe(rate(5, 7));
  });

  it('17. A DAY WITH NO STORED ROW IS NO RECORD, NOT AN ABSENCE', () => {
    const row = employeeAnalytics(JOINER, joinerDays, WORKING_7, IST);
    expect(row.noRecordDays).toBe(2);
    expect(row.absentDays).toBe(0);
  });

  it('17b. A NEEDS-REVIEW DAY IS NOT AN ABSENCE EITHER', () => {
    // The day carries a provisional status the evaluator flagged for a human.
    // Counting it as absence settles a question nobody has answered, and does
    // it in the direction that costs the employee.
    const flagged = [
      day({ businessDate: '2026-08-10', status: 'MISSING_PUNCH', evaluationState: 'NEEDS_REVIEW', punchOutAt: null }),
      day({ businessDate: '2026-08-11', status: 'ABSENT', evaluationState: 'CALCULATED', punchInAt: null, punchOutAt: null }),
    ];
    const row = employeeAnalytics(JOINER, flagged, WORKING_7, IST);
    expect(row.needsReviewDays).toBe(1);
    expect(row.absentDays).toBe(1);
    // One real absence and one unresolved day. Two would be the merge.
    expect(row.absentDays).not.toBe(2);
  });

  it('17c. A DAY WITH NO PUNCH IN IS NOT AN ARRIVAL, on time or otherwise', () => {
    // lateMinutes is 0 on a day nobody punched in, so a denominator of "every
    // day" rather than "every arrival" silently scores the absence as a
    // punctual one and flatters On-Time %.
    const noPunch = [
      day({ businessDate: '2026-08-10' }),
      day({ businessDate: '2026-08-11', status: 'MISSING_PUNCH', punchInAt: null, punchOutAt: null, lateMinutes: 0 }),
    ];
    const row = employeeAnalytics(JOINER, noPunch, WORKING_7, IST);
    expect(row.onTimeDays).toBe(1);
    expect(row.lateDays).toBe(0);
    expect(row.onTimePercent).toBe(100);
  });

  it('18. a stored row outside the employment window is ignored entirely', () => {
    const strayBeforeJoining = [
      ...joinerDays,
      day({ businessDate: '2026-08-03', status: 'ABSENT', punchInAt: null, punchOutAt: null }),
    ];
    const row = employeeAnalytics(JOINER, strayBeforeJoining, WORKING_7, IST);
    // One stray row dated before somebody joined must not put an absence
    // against their name.
    expect(row.absentDays).toBe(0);
  });

  it('19. required-hours completion comes from the STORED shortfall flag', () => {
    const withShortfall = [
      day({ businessDate: '2026-08-10' }),
      day({ businessDate: '2026-08-11', exceptionFlags: ['INSUFFICIENT_PRESENCE_SPAN'] }),
      day({ businessDate: '2026-08-12' }),
      day({ businessDate: '2026-08-13' }),
    ];
    const row = employeeAnalytics(JOINER, withShortfall, WORKING_7, IST);
    expect(row.shortfallDays).toBe(1);
    expect(row.requiredHoursCompletionPercent).toBe(75);
  });

  it('20. THE EFFECTIVE-WORK SHORTFALL IS A DIFFERENT FLAG AND IS NOT COUNTED HERE', () => {
    const workShortfallOnly = [
      day({ businessDate: '2026-08-10', exceptionFlags: ['INSUFFICIENT_EFFECTIVE_WORK'] }),
    ];
    const row = employeeAnalytics(JOINER, workShortfallOnly, WORKING_7, IST);
    // Presence and effective work answer different questions. A day that met
    // its presence requirement has not failed it because Workday counted less.
    expect(row.shortfallDays).toBe(0);
  });

  it('21. missing punch in and missing punch out are separate counts', () => {
    const rows = [
      day({ businessDate: '2026-08-10', punchInAt: null, punchOutAt: null, status: 'MISSING_PUNCH' }),
      day({ businessDate: '2026-08-11', punchOutAt: null, status: 'MISSING_PUNCH' }),
    ];
    const row = employeeAnalytics(JOINER, rows, WORKING_7, IST);
    expect(row.missingPunchInDays).toBe(1);
    expect(row.missingPunchOutDays).toBe(1);
  });

  it('22. an exempt employee reports no rates at all rather than zero ones', () => {
    const row = employeeAnalytics(employee({ attendanceRequired: false }), [], WORKING, IST);
    expect(row.notApplicable).toBe(true);
    expect(row.attendancePercent).toBeNull();
    expect(row.absentDays).toBe(0);
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('the company rollup', () => {
  const rowsFor = () => {
    const a = employeeAnalytics(
      employee({ id: 'emp-a', joiningDate: '2026-08-10' }),
      [
        day({ userId: 'emp-a', businessDate: '2026-08-10' }),
        day({ userId: 'emp-a', businessDate: '2026-08-11' }),
        day({ userId: 'emp-a', businessDate: '2026-08-12', status: 'LATE', lateMinutes: 23 }),
      ],
      WORKING,
      IST,
    );
    const b = employeeAnalytics(
      employee({
        id: 'emp-b', name: 'Vikram Shah', employeeId: 'TE-0555',
        departmentId: 'dept-support', departmentName: 'Support',
      }),
      [
        day({ userId: 'emp-b', businessDate: '2026-08-03', punchOutAt: null, status: 'MISSING_PUNCH' }),
        day({ userId: 'emp-b', businessDate: '2026-08-04', punchInAt: null, punchOutAt: null, status: 'MISSING_PUNCH' }),
        day({ userId: 'emp-b', businessDate: '2026-08-05', exceptionFlags: ['INSUFFICIENT_PRESENCE_SPAN'] }),
      ],
      WORKING,
      IST,
    );
    return [a, b];
  };

  it('23. RATES ARE RECOMPUTED FROM EMPLOYEE-DAYS, not averaged from percentages', () => {
    const rows = rowsFor();
    const total = summarise(rows);
    // Averaging the two people's own percentages would weight a three-day
    // joiner the same as somebody eligible for the whole period.
    const naiveAverage =
      ((rows[0].attendancePercent ?? 0) + (rows[1].attendancePercent ?? 0)) / 2;
    expect(total.attendancePercent).not.toBe(Number(naiveAverage.toFixed(2)));
    expect(total.attendancePercent).toBe(
      rate(total.presentDays + total.halfDays * 0.5, total.attendanceDenominator),
    );
  });

  it('24. UNRESOLVED AND EXEMPT EMPLOYEES ARE EXCLUDED FROM RATES AND REPORTED SEPARATELY', () => {
    const rows = [
      ...rowsFor(),
      employeeAnalytics(employee({ id: 'emp-c', joiningDate: null }), [], WORKING, IST),
      employeeAnalytics(employee({ id: 'emp-d', attendanceRequired: false }), [], WORKING, IST),
    ];
    const total = summarise(rows);
    expect(total.employees).toBe(4);
    expect(total.employeesEmploymentUnresolved).toBe(1);
    expect(total.employeesNotApplicable).toBe(1);
    // Their zero days must not have entered the denominator and dragged the
    // company figure down.
    expect(total.attendanceDenominator).toBe(summarise(rowsFor()).attendanceDenominator);
  });

  it('25. on-time and late percentages share ONE denominator and sum to 100', () => {
    const total = summarise(rowsFor());
    expect((total.onTimePercent ?? 0) + (total.latePercent ?? 0)).toBe(100);
  });

  it('26. departments are compared neutrally, in name order rather than by score', () => {
    const breakdown = departmentBreakdown(rowsFor());
    expect(breakdown.map((d) => d.departmentName)).toEqual(['Platform', 'Support']);
    // Each department's figures come from its own days, not from a share of
    // the company total.
    expect(breakdown[0].presentDays).toBe(3);
  });

  it('27. an employee with no department is named, not dropped', () => {
    const rows = [
      employeeAnalytics(
        employee({ id: 'emp-x', departmentId: null, departmentName: null }),
        [day({ userId: 'emp-x', businessDate: '2026-08-03' })],
        WORKING,
        IST,
      ),
    ];
    expect(departmentBreakdown(rows)[0].departmentName).toBe('No department');
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('time metrics', () => {
  const days = [
    day({ businessDate: '2026-08-10' }),
    day({
      businessDate: '2026-08-11',
      punchInAt: '2026-08-11T04:17:00.000Z', // 09:47 IST
      punchOutAt: '2026-08-11T13:29:00.000Z', // 18:59 IST
      workedMinutes: 495, breakMinutes: 57,
    }),
    day({ businessDate: '2026-08-12', punchOutAt: null }),
  ];

  it('28. ONLY DAYS WITH BOTH PUNCHES ARE AVERAGED', () => {
    const metrics = timeMetrics(days, IST);
    expect(metrics.sampleSize).toBe(2);
    // The half-punched day contributes nothing. Counting it as a zero would
    // report the company at roughly two thirds of the hours it worked.
    expect(metrics.averageOfficePresenceMinutes).toBe(552);
  });

  it('29. presence, effective work and break are three separate averages', () => {
    const metrics = timeMetrics(days, IST);
    expect(metrics.averageOfficePresenceMinutes).toBe(552);
    expect(metrics.averageEffectiveWorkMinutes).toBe(503);
    expect(metrics.averageBreakMinutes).toBe(49);
    expect(metrics.averageOfficePresenceMinutes).not.toBe(metrics.averageEffectiveWorkMinutes);
  });

  it('30. arrival averages and medians are both reported in company minutes', () => {
    const metrics = timeMetrics(days, IST);
    expect(metrics.averagePunchInMinutes).toBe(602); // mean of 617 and 587
    expect(metrics.medianPunchInMinutes).toBe(602);
    expect(metrics.averagePunchOutMinutes).toBe(1154);
  });

  it('31. a median is the middle value, not the mean', () => {
    expect(median([1, 2, 30])).toBe(2);
    expect(median([1, 3])).toBe(2);
    expect(median([])).toBeNull();
  });

  it('32. nothing to measure reports null everywhere and a zero sample', () => {
    const metrics = timeMetrics([], IST);
    expect(metrics.sampleSize).toBe(0);
    expect(metrics.averageOfficePresenceMinutes).toBeNull();
    expect(metrics.medianPunchInMinutes).toBeNull();
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('trend', () => {
  const eligibleByUser = new Map([
    ['emp-a', new Set(['2026-08-10', '2026-08-11', '2026-08-12'])],
    ['emp-b', new Set(['2026-08-10', '2026-08-11'])],
  ]);
  const days = [
    day({ userId: 'emp-a', businessDate: '2026-08-10' }),
    day({ userId: 'emp-a', businessDate: '2026-08-11', status: 'LATE', lateMinutes: 19 }),
    day({ userId: 'emp-b', businessDate: '2026-08-10' }),
  ];

  it('33. EACH BUCKET IS MEASURED AGAINST ITS OWN ELIGIBLE DAYS', () => {
    const points = trend(days, eligibleByUser, 'day');
    const tenth = points.find((p) => p.bucket === '2026-08-10');
    const twelfth = points.find((p) => p.bucket === '2026-08-12');
    expect(tenth!.eligibleEmployeeDays).toBe(2);
    expect(tenth!.attendancePercent).toBe(100);
    // Only one person was eligible on the 12th and no row exists: a gap, not
    // a company-wide collapse.
    expect(twelfth!.eligibleEmployeeDays).toBe(1);
    expect(twelfth!.attendancePercent).toBe(0);
  });

  it('34. a day outside somebody’s eligibility never reaches a bucket', () => {
    const stray = [...days, day({ userId: 'emp-b', businessDate: '2026-08-12' })];
    const points = trend(stray, eligibleByUser, 'day');
    expect(points.find((p) => p.bucket === '2026-08-12')!.presentDays).toBe(0);
  });

  it('35. buckets come back in date order', () => {
    expect(trend(days, eligibleByUser, 'day').map((p) => p.bucket)).toEqual([
      '2026-08-10', '2026-08-11', '2026-08-12',
    ]);
  });

  it('36. a week bucket is the Monday of that week', () => {
    expect(weekBucket('2026-08-13')).toBe('2026-08-10'); // a Thursday
    expect(weekBucket('2026-08-10')).toBe('2026-08-10'); // the Monday itself
  });

  it('37. month granularity collapses the range to one point per month', () => {
    const points = trend(days, eligibleByUser, 'month');
    expect(points).toHaveLength(1);
    expect(points[0].bucket).toBe('2026-08');
    expect(points[0].eligibleEmployeeDays).toBe(5);
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('data quality reports what somebody can go and fix', () => {
  const rows = [
    employeeAnalytics(
      employee({ id: 'emp-a' }),
      [day({ userId: 'emp-a', businessDate: '2026-08-03', punchOutAt: null })],
      WORKING,
      IST,
    ),
    employeeAnalytics(employee({ id: 'emp-c', joiningDate: null }), [], WORKING, IST),
    employeeAnalytics(employee({ id: 'emp-d', category: null }), [], WORKING, IST),
  ];

  it('38. missing master data is counted, not silently worked around', () => {
    const quality = dataQuality(rows, [], new Map(), zeroCorrections(), true);
    expect(quality.employeesMissingJoiningDate).toBe(1);
    expect(quality.employeesEmploymentCategoryUnresolved).toBe(1);
  });

  it('39. correction counts are passed through from their own tables', () => {
    const quality = dataQuality(rows, [], new Map(), {
      pendingRegularizations: 4,
      manualRecoveries: 2,
      importedCorrections: 9,
    }, true);
    expect(quality.pendingRegularizations).toBe(4);
    expect(quality.manualRecoveries).toBe(2);
    expect(quality.importedCorrections).toBe(9);
  });

  it('40. A CALENDAR CONFLICT IS REPORTED, NOT RESOLVED', () => {
    // A row saying HOLIDAY on a date the calendar calls a working day. Picking
    // a winner here would decide an attendance question this module has no
    // authority over.
    const eligible = new Map([['emp-a', new Set(['2026-08-03'])]]);
    const quality = dataQuality(
      rows,
      [day({ userId: 'emp-a', businessDate: '2026-08-03', status: 'HOLIDAY' })],
      eligible,
      zeroCorrections(),
      true,
    );
    expect(quality.calendarConflicts).toBe(1);
  });

  it('41. an unresolved weekly-off policy is surfaced, because the totals depend on it', () => {
    expect(dataQuality(rows, [], new Map(), zeroCorrections(), false).calendarResolved).toBe(false);
  });
});

function zeroCorrections() {
  return { pendingRegularizations: 0, manualRecoveries: 0, importedCorrections: 0 };
}
