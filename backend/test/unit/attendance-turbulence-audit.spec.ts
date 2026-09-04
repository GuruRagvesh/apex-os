import { readFileSync } from 'fs';
import { resolve } from 'path';
import {
  DISCREPANCY_CLASSES,
  IMPLAUSIBLE_PRESENCE_MINUTES,
  autoRemediableDays,
  classByKey,
  classifyDay,
  guessEmployment,
  isRepresentableInSixths,
  monthOf,
  monthPhase,
  presenceMinutes,
  tally,
  toUnits,
  type DayFacts,
  type Observation,
} from '../../scripts/audit/turbulence-classify';
import { describeTarget, parseArgs } from '../../scripts/audit/run-attendance-turbulence';

/**
 * The Stage 2 auditor.
 *
 * Two jobs. The first is the one that lets this be pointed at production at
 * all: proving the runner cannot write. The second is that the counting means
 * what the report says it means -- a number in a remediation board decides how
 * much work the company signs up for, and a miscounted class is worse than an
 * absent one because it looks like knowledge.
 */

const RUNNER = readFileSync(
  resolve(__dirname, '../../scripts/audit/run-attendance-turbulence.ts'),
  'utf8',
);

/** Comments legitimately discuss the writes the code must not perform. */
const strip = (s: string) =>
  s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
const CODE = strip(RUNNER);

const day = (over: Partial<DayFacts> = {}): DayFacts => ({
  userId: 'u1',
  date: new Date(Date.UTC(2026, 7, 20)),
  status: 'PRESENT',
  punchInAt: new Date('2026-08-20T04:00:00Z'),
  punchOutAt: new Date('2026-08-20T13:00:00Z'),
  lateMinutes: 0,
  leaveDeducted: 0,
  lwpDeducted: 0,
  sourceFingerprint: 'abc',
  evaluationState: 'CALCULATED',
  updatedAt: new Date('2026-08-20T14:00:00Z'),
  joiningDate: new Date(Date.UTC(2025, 0, 1)),
  lastWorkingDate: null,
  monthCloseStatus: null,
  monthClosedAt: null,
  ...over,
});

// ════════════════════════════════════════════════════════════════════════════
describe('the auditor cannot write', () => {
  // THE PROPERTY THAT LETS THIS TOUCH PRODUCTION. Asserted against the source
  // rather than by running it, because a test that only proves "it did not
  // write this time" proves nothing about the next input.
  const WRITE_VERBS = [
    '.update(', '.updateMany(', '.delete(', '.deleteMany(',
    '.create(', '.createMany(', '.upsert(', '.executeRaw',
    '$executeRaw', '$executeRawUnsafe', '.$transaction(',
  ];

  it.each(WRITE_VERBS)('1. never calls %s', (verb) => {
    expect(CODE).not.toContain(verb);
  });

  it('2. contains no write SQL of any kind', () => {
    expect(CODE).not.toMatch(/\b(INSERT\s+INTO|UPDATE\s+"|DELETE\s+FROM|TRUNCATE|DROP\s+|ALTER\s+)/i);
  });

  it('3. every raw statement is a SELECT', () => {
    const raws = CODE.match(/\$queryRaw[\s\S]{0,40}?`([\s\S]*?)`/g) ?? [];
    expect(raws.length).toBeGreaterThan(0);
    for (const raw of raws) {
      expect(raw).toMatch(/SELECT/i);
    }
  });

  it('4. reads AUDIT_DATABASE_URL and never falls back to DATABASE_URL', () => {
    // A diagnostic that picks up whatever connection string happens to be
    // exported is one shell history away from the wrong database.
    expect(CODE).toContain('AUDIT_DATABASE_URL');
    expect(CODE).not.toMatch(/env\.DATABASE_URL/);
  });

  it('5. the only file written is the drill-down CSV the caller asked for', () => {
    const writes = CODE.match(/writeFileSync\(/g) ?? [];
    expect(writes).toHaveLength(1);
    expect(CODE).toMatch(/if \(args\.csvPath\)[\s\S]{0,200}writeFileSync\(/);
  });

  it('6. personal drill-down never reaches stdout', () => {
    // The summary gets pasted into chat; a per-employee dump must not. The
    // property is that no drill-down identifier is ever an ARGUMENT to a log
    // call -- its row count may be, once it is a plain number.
    expect(CODE).not.toMatch(/console\.log\([^)]*csvRows/);
    expect(CODE).toMatch(/writeFileSync\(\s*args\.csvPath/);
  });

  it('7. the connection string is never printed', () => {
    // Bans a RAW interpolation of the URL. describeTarget(url) is the masked
    // path and must remain allowed, or the guard would forbid the safe form
    // along with the unsafe one and get weakened later to make it pass.
    expect(CODE).not.toMatch(/\$\{\s*url\s*\}/);
    expect(CODE).not.toMatch(/console\.log\(\s*url\s*\)/);
    expect(CODE).toMatch(/describeTarget\(url\)/);
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('target description leaks nothing', () => {
  it('8. shows host and database, never the credential', () => {
    const out = describeTarget('postgresql://apex:sup3rs3cret@db.example.com:5432/apex_db');
    expect(out).toBe('db.example.com/apex_db');
    expect(out).not.toContain('sup3rs3cret');
    expect(out).not.toContain('apex:');
  });

  it('9. an unparseable URL does not throw or echo itself', () => {
    expect(describeTarget('not a url')).toBe('(unparseable)');
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('sixths', () => {
  it('10. the halves already in production convert exactly', () => {
    expect(toUnits(0.5)).toBe(3);
    expect(toUnits(1)).toBe(6);
    expect(toUnits(0)).toBe(0);
  });

  it('11. a third stored as a Float is recognised as a third', () => {
    expect(toUnits(1 / 3)).toBe(2);
    expect(toUnits(5 / 6)).toBe(5);
    expect(isRepresentableInSixths(1 / 3)).toBe(true);
  });

  it('11b. a third that has DRIFTED is still a third', () => {
    // The clean literals above all multiply back to whole numbers exactly, so
    // they never exercise the tolerance -- a mutation removing it survived
    // every one of them. This is the case the tolerance exists for: a value
    // that has been through arithmetic and landed a few ulps off.
    const drifted = 1 / 3 + Number.EPSILON;
    expect(drifted * 6).not.toBe(2); // proves the tolerance is load-bearing
    expect(toUnits(drifted)).toBe(2);
    expect(isRepresentableInSixths(drifted)).toBe(true);
  });

  it('12. a value that is genuinely not a sixth is refused', () => {
    expect(toUnits(0.4)).toBeNull();
    expect(toUnits(0.7)).toBeNull();
    expect(isRepresentableInSixths(0.4)).toBe(false);
  });

  it('13. absent is not the same as zero', () => {
    expect(toUnits(null)).toBeNull();
    // ...but an absent deduction is not a discrepancy to report.
    expect(isRepresentableInSixths(null)).toBe(true);
    expect(isRepresentableInSixths(undefined)).toBe(true);
  });

  it('14. a negative deduction is never representable', () => {
    expect(toUnits(-0.5)).toBeNull();
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('classifying one day', () => {
  it('15. a clean day is in no class at all', () => {
    expect(classifyDay(day())).toEqual([]);
  });

  it('16. P0-B: lateness measured and then exempted', () => {
    expect(classifyDay(day({ lateMinutes: 25, status: 'LATE_EXEMPTED' })))
      .toContain('LATE_EXEMPTED_SUPPRESSION');
  });

  it('16b. an exemption with NO measured lateness is not suppression', () => {
    // The class is "lateness was measured and then discarded". A day carrying
    // the exempted status with zero late minutes discarded nothing, and
    // counting it would inflate the P0 board with days that are simply fine.
    expect(classifyDay(day({ lateMinutes: 0, status: 'LATE_EXEMPTED' })))
      .not.toContain('LATE_EXEMPTED_SUPPRESSION');
  });

  it('17. a LATE day that was NOT exempted is not a discrepancy', () => {
    // The class is about suppression, not about lateness. Counting honest LATE
    // days here would inflate the remediation board with correct behaviour.
    expect(classifyDay(day({ lateMinutes: 25, status: 'LATE' })))
      .not.toContain('LATE_EXEMPTED_SUPPRESSION');
  });

  it('18. P0-C: a day before joining, and a day after leaving', () => {
    expect(
      classifyDay(day({ joiningDate: new Date(Date.UTC(2026, 8, 1)) })),
    ).toContain('OUTSIDE_EMPLOYMENT_WINDOW');
    expect(
      classifyDay(day({ lastWorkingDate: new Date(Date.UTC(2026, 7, 1)) })),
    ).toContain('OUTSIDE_EMPLOYMENT_WINDOW');
  });

  it('19. the joining and leaving days THEMSELVES are inside the window', () => {
    // Boundary. Somebody who joined on the 20th worked on the 20th.
    expect(
      classifyDay(day({ joiningDate: new Date(Date.UTC(2026, 7, 20)) })),
    ).not.toContain('OUTSIDE_EMPLOYMENT_WINDOW');
    expect(
      classifyDay(day({ lastWorkingDate: new Date(Date.UTC(2026, 7, 20)) })),
    ).not.toContain('OUTSIDE_EMPLOYMENT_WINDOW');
  });

  it('20. an employee with no joining date is not accused of anything', () => {
    // Absence of the date is its own class (MISSING_JOINING_DATE), counted over
    // employees. Treating null as "joined at epoch" would silently clear them.
    expect(classifyDay(day({ joiningDate: null }))).not.toContain('OUTSIDE_EMPLOYMENT_WINDOW');
  });

  it('21. impossible and implausible spans are different findings', () => {
    const zero = day({ punchOutAt: new Date('2026-08-20T04:00:00Z') });
    expect(classifyDay(zero)).toContain('IMPOSSIBLE_PRESENCE');
    expect(classifyDay(zero)).not.toContain('IMPLAUSIBLE_PRESENCE');

    const huge = day({ punchOutAt: new Date('2026-08-20T23:00:00Z') });
    expect(presenceMinutes(huge)!).toBeGreaterThan(IMPLAUSIBLE_PRESENCE_MINUTES);
    expect(classifyDay(huge)).toContain('IMPLAUSIBLE_PRESENCE');
  });

  it('22. a missing punch on a LEAVE day is not a missing punch', () => {
    expect(classifyDay(day({ status: 'LEAVE', punchInAt: null, punchOutAt: null })))
      .toEqual([]);
    for (const status of ['HOLIDAY', 'WEEKLY_OFF', 'LWP']) {
      expect(classifyDay(day({ status, punchInAt: null, punchOutAt: null }))).toEqual([]);
    }
  });

  it('23. but a missing punch on a working day is', () => {
    expect(classifyDay(day({ punchInAt: null }))).toContain('MISSING_PUNCH_IN');
    expect(classifyDay(day({ punchOutAt: null }))).toContain('MISSING_PUNCH_OUT');
  });

  it('24. leave with punches is contradictory', () => {
    expect(classifyDay(day({ status: 'LEAVE' }))).toContain('LEAVE_WITH_PUNCHES');
  });

  it('25. a row changed AFTER its month was sealed', () => {
    const sealed = day({
      monthCloseStatus: 'SENT',
      monthClosedAt: new Date('2026-09-01T00:00:00Z'),
      updatedAt: new Date('2026-09-03T00:00:00Z'),
    });
    expect(classifyDay(sealed)).toContain('SETTLED_MONTH_MUTATED');
  });

  it('26. a row changed BEFORE the seal is not', () => {
    const fine = day({
      monthCloseStatus: 'SENT',
      monthClosedAt: new Date('2026-09-01T00:00:00Z'),
      updatedAt: new Date('2026-08-30T00:00:00Z'),
    });
    expect(classifyDay(fine)).not.toContain('SETTLED_MONTH_MUTATED');
  });

  it('27. one day can be in several classes, and is not collapsed', () => {
    // An employee-day can genuinely be both outside its window and impossible.
    // Reporting only the worst would hide the second from whoever fixes it.
    const bad = day({
      joiningDate: new Date(Date.UTC(2026, 8, 1)),
      punchOutAt: new Date('2026-08-20T04:00:00Z'),
      leaveDeducted: 0.4,
    });
    const hits = classifyDay(bad);
    expect(hits).toContain('OUTSIDE_EMPLOYMENT_WINDOW');
    expect(hits).toContain('IMPOSSIBLE_PRESENCE');
    expect(hits).toContain('FLOAT_LEAVE_UNITS');
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('month phase', () => {
  it('28. REVIEWING counts as OPEN, matching the settlement rules', () => {
    // A month under review is deliberately still correctable. Reporting it as
    // sealed would make remediation look more expensive than it is.
    expect(monthPhase('REVIEWING')).toBe('OPEN');
    expect(monthPhase('OPEN')).toBe('OPEN');
    expect(monthPhase(null)).toBe('OPEN');
    expect(monthPhase('FINALIZED')).toBe('FINALIZED');
    expect(monthPhase('SENT')).toBe('SENT');
  });

  it('29. months are UTC-derived, matching the @db.Date column', () => {
    expect(monthOf(new Date(Date.UTC(2026, 0, 1)))).toBe('2026-01');
    expect(monthOf(new Date(Date.UTC(2026, 11, 31)))).toBe('2026-12');
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('aggregation', () => {
  const obs = (over: Partial<Observation> = {}): Observation => ({
    classKey: 'MISSING_PUNCH_OUT',
    userId: 'u1',
    month: '2026-08',
    phase: 'OPEN',
    ...over,
  });

  it('30. employees is a DISTINCT count, not a sum of days', () => {
    // One person on ninety bad days is one person to talk to.
    const t = tally([obs(), obs(), obs()]);
    expect(t[0].employeeDays).toBe(3);
    expect(t[0].employees).toBe(1);
  });

  it('31. days split by month phase', () => {
    const t = tally([
      obs({ phase: 'OPEN' }),
      obs({ phase: 'FINALIZED' }),
      obs({ phase: 'SENT' }),
      obs({ phase: 'SENT' }),
    ]);
    expect(t[0].byPhase).toEqual({ OPEN: 1, FINALIZED: 1, SENT: 2 });
  });

  it('32. P0 classes sort above P1, then by volume', () => {
    const t = tally([
      obs({ classKey: 'MISSING_PUNCH_OUT' }),
      obs({ classKey: 'MISSING_PUNCH_OUT', userId: 'u2' }),
      obs({ classKey: 'IMPOSSIBLE_PRESENCE' }),
    ]);
    expect(t[0].key).toBe('IMPOSSIBLE_PRESENCE');
    expect(t[0].severity).toBe('P0');
  });

  it('33. an unknown class is refused rather than silently counted', () => {
    expect(() => classByKey('MADE_UP')).toThrow(/Unknown discrepancy class/);
  });

  it('34. every declared class carries a meaning', () => {
    for (const c of DISCREPANCY_CLASSES) {
      expect(c.meaning.length).toBeGreaterThan(20);
      expect(['P0', 'P1', 'P2']).toContain(c.severity);
    }
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('what may be repaired without asking Finance', () => {
  const t = (over: any = {}) =>
    ({
      key: 'MISSING_PUNCH_OUT',
      title: '',
      severity: 'P1' as const,
      remediation: 'REEVALUATE_OPEN_MONTH' as const,
      employeeDays: 10,
      employees: 3,
      months: [],
      byPhase: { OPEN: 6, FINALIZED: 3, SENT: 1 },
      ...over,
    });

  it('35. ONLY open-month days are ever auto-remediable', () => {
    // The §3 decision, enforced here rather than remembered later.
    expect(autoRemediableDays(t())).toBe(6);
  });

  it('36. a report-only class offers nothing, even in an open month', () => {
    expect(autoRemediableDays(t({ remediation: 'DISCREPANCY_REPORT_ONLY' }))).toBe(0);
  });

  it('37. a class needing per-row judgement is never bulk-repaired', () => {
    expect(autoRemediableDays(t({ remediation: 'HR_REVIEW_EACH' }))).toBe(0);
  });

  it('38. no class both seals a month and offers bulk repair', () => {
    for (const c of DISCREPANCY_CLASSES) {
      const sealed = autoRemediableDays({
        ...t(), remediation: c.remediation, byPhase: { OPEN: 0, FINALIZED: 5, SENT: 5 },
      });
      expect(sealed).toBe(0);
    }
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('employment category guessing', () => {
  it('39. an intern is recognised from the designation', () => {
    expect(guessEmployment({ designation: 'Software Intern' })).toBe('INTERN');
  });

  it('40. a completed probation reads as confirmed', () => {
    for (const p of ['Completed', 'N/A', 'None', '-']) {
      expect(guessEmployment({ probationPeriod: p })).toBe('CONFIRMED');
    }
  });

  it('41. A DURATION IS AMBIGUOUS, NOT PROBATION', () => {
    // "3 months" does not say whether those three months have ENDED. Guessing
    // PROBATION here would deny somebody Emergency Leave they are entitled to.
    expect(guessEmployment({ probationPeriod: '3 months' })).toBe('AMBIGUOUS');
    expect(guessEmployment({ probationPeriod: '6 Months' })).toBe('AMBIGUOUS');
  });

  it('42. full-time with nothing else said is ambiguous, not confirmed', () => {
    // employmentType is Full-time/Part-time -- a different question entirely.
    expect(guessEmployment({ employmentType: 'Full-time' })).toBe('AMBIGUOUS');
  });

  it('43. an empty record is ambiguous', () => {
    expect(guessEmployment({})).toBe('AMBIGUOUS');
  });
});
