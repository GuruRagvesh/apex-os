import {
  RECOGNISED_UNITS,
  UNIT_TOLERANCE,
  strictLegacyFloatToUnits,
  summariseDistribution,
} from '../../src/modules/platform/attendance/audit/legacy-units-audit';
import {
  compareDay,
  summariseComparison,
  type DayComparison,
  type OfficialRow,
} from '../../src/modules/platform/attendance/audit/shadow-comparison';
import type { EvaluationResult } from '../../src/modules/platform/attendance/vnext/vnext-evaluator';

/**
 * Gate 4 and Gate 5 audit tooling.
 *
 * FLOATS ARE DELIBERATELY UGLY HERE. Every fraction is written the way it would
 * actually reach the database -- through division and addition, not as a tidy
 * literal -- because a converter tested only against 0.5 and 1 proves nothing
 * about the values production holds.
 *
 * Nothing in this suite writes anything. The modules under test take data and
 * return verdicts; there is no Prisma, no clock and no flag.
 */

const candidate = (over: Partial<EvaluationResult> = {}): EvaluationResult => ({
  resolution: 'RESOLVED',
  status: 'LATE',
  rawPenaltyUnits: 3,
  cappedPenaltyUnits: 3,
  casualLeaveUnitsToConsume: 3,
  unpaidUnits: 0,
  reasonCodes: [],
  ...over,
} as EvaluationResult);

const officialRow = (over: Partial<OfficialRow> = {}): OfficialRow => ({
  userId: 'emp-4417',
  businessDate: '2026-09-14',
  status: 'LATE',
  leaveDeducted: 0.5,
  lwpDeducted: 0,
  ...over,
});

// ════════════════════════════════════════════════════════════════════════════
describe('the strict converter recognises exactly five amounts', () => {
  it('1. THE SUPPORTED FRACTIONS CONVERT, including arithmetic-derived ones', () => {
    expect(strictLegacyFloatToUnits(0)).toEqual({ kind: 'RECOGNISED', units: 0, days: 0 });
    // Written as division, which is how the value actually arises.
    expect(strictLegacyFloatToUnits(1 / 3).kind).toBe('RECOGNISED');
    expect((strictLegacyFloatToUnits(1 / 3) as any).units).toBe(2);
    expect((strictLegacyFloatToUnits(0.5) as any).units).toBe(3);
    expect((strictLegacyFloatToUnits(5 / 6) as any).units).toBe(5);
    expect((strictLegacyFloatToUnits(1) as any).units).toBe(6);
  });

  it('2. UGLY REPRESENTATIONS OF A THIRD AND FIVE-SIXTHS STILL CONVERT', () => {
    // Every one of these is a double that a real sum or product produces.
    for (const [label, value, units] of [
      ['1/6+1/6', 1 / 6 + 1 / 6, 2],
      ['2/6', 2 / 6, 2],
      ['0.3333333333333333', 0.3333333333333333, 2],
      ['1/2+1/3', 0.5 + 1 / 3, 5],
      ['1-1/6', 1 - 1 / 6, 5],
      ['0.8333333333333334', 0.8333333333333334, 5],
      ['0.8333333333333333', 0.8333333333333333, 5],
      ['six sixths summed', [1, 2, 3, 4, 5, 6].reduce((a) => a + 1 / 6, 0), 6],
    ] as Array<[string, number, number]>) {
      const verdict = strictLegacyFloatToUnits(value);
      expect({ label, kind: verdict.kind, units: (verdict as any).units })
        .toEqual({ label, kind: 'RECOGNISED', units });
    }
  });

  it('3. AN ARBITRARY VALUE IS NEVER ROUNDED INTO A SUPPORTED ONE', () => {
    const v = strictLegacyFloatToUnits(0.41);
    expect(v.kind).toBe('UNRECOGNISED');
    expect((v as any).reason).toBe('NOT_A_SIXTH');
    // The original value survives, because the point is to hand somebody the row.
    expect((v as any).days).toBe(0.41);
  });

  it('4. A TYPED TRUNCATION IS NOT A THIRD', () => {
    // 0.33333 scaled is 1.99998 -- off by 2e-5, which no honest tolerance
    // covers. Accepting it would silently restate what somebody typed.
    expect(strictLegacyFloatToUnits(0.33333).kind).toBe('UNRECOGNISED');
    expect(strictLegacyFloatToUnits(0.8333).kind).toBe('UNRECOGNISED');
  });

  it('5. NEGATIVE IS REFUSED, and says so specifically', () => {
    const v = strictLegacyFloatToUnits(-0.5);
    expect(v.kind).toBe('UNRECOGNISED');
    expect((v as any).reason).toBe('NEGATIVE');
  });

  it('6. MORE THAN A DAY IS REFUSED', () => {
    for (const value of [1.5, 2, 7 / 6]) {
      const v = strictLegacyFloatToUnits(value);
      expect({ value, kind: v.kind }).toEqual({ value, kind: 'UNRECOGNISED' });
    }
    // 1.5 is a clean whole number of sixths (9), so the reason must be the
    // specific one, not the generic not-a-sixth.
    expect((strictLegacyFloatToUnits(1.5) as any).reason).toBe('EXCEEDS_ONE_DAY');
  });

  it('7. A WHOLE SIXTH OUTSIDE THE RECOGNISED SET IS A FINDING, not a conversion', () => {
    // 1/6 and 2/3 are whole sixths the engine's own helper would happily
    // convert. No consequence path produces them, so here they are findings.
    for (const [value, units] of [[1 / 6, 1], [2 / 3, 4], [4 / 6, 4]] as Array<[number, number]>) {
      const v = strictLegacyFloatToUnits(value);
      expect({ value, kind: v.kind, reason: (v as any).reason })
        .toEqual({ value, kind: 'UNRECOGNISED', reason: 'UNSUPPORTED_FRACTION' });
      expect(RECOGNISED_UNITS).not.toContain(units);
    }
  });

  it('8. NULL IS ABSENT, not zero and not unrecognised', () => {
    expect(strictLegacyFloatToUnits(null)).toEqual({ kind: 'ABSENT' });
    expect(strictLegacyFloatToUnits(undefined)).toEqual({ kind: 'ABSENT' });
    expect(strictLegacyFloatToUnits(NaN).kind).toBe('UNRECOGNISED');
    expect((strictLegacyFloatToUnits(Infinity) as any).reason).toBe('NOT_FINITE');
  });

  it('9. the tolerance is narrower than any real representation error needs', () => {
    // Guards the constant itself: a later widening to 1e-6 would let the typed
    // truncations in test 4 through.
    expect(UNIT_TOLERANCE).toBeLessThanOrEqual(1e-12);
    const worst = [1, 2, 3, 4, 5, 6].reduce((a) => a + 1 / 6, 0) * 6;
    expect(Math.abs(worst - Math.round(worst))).toBeLessThan(UNIT_TOLERANCE);
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('the distribution report', () => {
  it('10. totals every recognised value into its unit bucket', () => {
    const report = summariseDistribution('leaveDeducted', [
      { days: 0, count: 1402 },
      { days: 0.5, count: 37 },
      { days: 1 / 3, count: 11 },
      { days: 5 / 6, count: 4 },
      { days: 1, count: 19 },
    ]);
    expect(report.byUnits).toEqual({ '0': 1402, '2': 11, '3': 37, '5': 4, '6': 19, UNRECOGNISED: 0 });
    expect(report.totalRows).toBe(1473);
    expect(report.safeToConvert).toBe(true);
  });

  it('11. ONE UNCONVERTIBLE VALUE MAKES THE WHOLE COLUMN UNSAFE', () => {
    const report = summariseDistribution('lwpDeducted', [
      { days: 0, count: 900 },
      { days: 0.41, count: 2 },
    ]);
    expect(report.safeToConvert).toBe(false);
    expect(report.unrecognisedRows).toBe(2);
    expect(report.unrecognisedValues[0]).toMatchObject({ days: 0.41, reason: 'NOT_A_SIXTH' });
  });

  it('12. A NULL IS NOT FOLDED INTO THE ZERO BUCKET', () => {
    // Reporting nulls as zero days would declare a column fully convertible
    // when part of it holds no value at all.
    const report = summariseDistribution('leaveDeducted', [
      { days: null, count: 5 },
      { days: 0, count: 10 },
    ]);
    expect(report.byUnits['0']).toBe(10);
    expect(report.totalRows).toBe(15);
  });

  it('13. values come back commonest first, so the tail is the interesting part', () => {
    const report = summariseDistribution('leaveDeducted', [
      { days: 0.5, count: 3 },
      { days: 0, count: 500 },
    ]);
    expect(report.values[0].count).toBe(500);
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('candidate penalty units never decide a mismatch', () => {
  it('14. AGREEING STATUS, LEAVE AND UNPAID IS SAME even with a candidate penalty', () => {
    // The official row has no penalty column at all. Comparing the candidate's
    // 3 units against an assumed official 0 would mark this DIFFERENT, which is
    // the manufactured mismatch this layer exists to prevent.
    const out = compareDay(
      officialRow({ status: 'LATE', leaveDeducted: 0.5, lwpDeducted: 0 }),
      candidate({ status: 'LATE', cappedPenaltyUnits: 3, casualLeaveUnitsToConsume: 3, unpaidUnits: 0 }),
    );
    expect(out.comparisonClass).toBe('SAME');
    expect(out.candidateOnlyPenaltyUnits).toBe(3);
    expect(out.counted).toBe(true);
  });

  it('15. A DIFFERENT PENALTY ALONE IS STILL SAME', () => {
    // Same status, same leave, same unpaid, wildly different penalty. The
    // penalty has no official equivalent, so it cannot make the day differ.
    const out = compareDay(
      officialRow({ leaveDeducted: 0.5 }),
      candidate({ cappedPenaltyUnits: 6, casualLeaveUnitsToConsume: 3, unpaidUnits: 0 }),
    );
    expect(out.comparisonClass).toBe('SAME');
    expect(out.candidateOnlyPenaltyUnits).toBe(6);
  });

  it('16. A DIFFERENT STATUS IS A DIFFERENCE', () => {
    const out = compareDay(
      officialRow({ status: 'PRESENT' }),
      candidate({ status: 'LATE' }),
    );
    expect(out.comparisonClass).not.toBe('SAME');
    expect(out.counted).toBe(true);
  });

  it('17. A DIFFERENT LEAVE AMOUNT IS A DIFFERENCE — that leg is NOT weakened', () => {
    const out = compareDay(
      officialRow({ leaveDeducted: 1 }), // 6 units official
      candidate({ casualLeaveUnitsToConsume: 3 }), // 3 units candidate
    );
    expect(out.comparisonClass).not.toBe('SAME');
  });

  it('18. A DIFFERENT UNPAID AMOUNT IS A DIFFERENCE — nor is that one', () => {
    const out = compareDay(
      officialRow({ leaveDeducted: 0.5, lwpDeducted: 0.5 }),
      candidate({ casualLeaveUnitsToConsume: 3, unpaidUnits: 0 }),
    );
    expect(out.comparisonClass).not.toBe('SAME');
  });

  it('19. AN UNCONVERTIBLE OFFICIAL FLOAT LEAVES THE COMPARISON ENTIRELY', () => {
    const out = compareDay(officialRow({ leaveDeducted: 0.41 }), candidate());
    expect(out.comparisonClass).toBe('LEGACY_VALUE_UNRECOGNISED');
    expect(out.counted).toBe(false);
    expect(out.unrecognised).toEqual({ column: 'leaveDeducted', days: 0.41, reason: 'NOT_A_SIXTH' });
    // Never silently blamed on VNext.
    expect(out.reasonCodes).toEqual(['OFFICIAL_LEAVEDEDUCTED_NOT_A_SIXTH']);
  });

  it('20. the unpaid column is checked for convertibility too', () => {
    const out = compareDay(officialRow({ lwpDeducted: 2 }), candidate());
    expect(out.comparisonClass).toBe('LEGACY_VALUE_UNRECOGNISED');
    expect(out.unrecognised).toMatchObject({ column: 'lwpDeducted', reason: 'EXCEEDS_ONE_DAY' });
  });

  it('21. an unresolved candidate is its own class, not a policy difference', () => {
    const out = compareDay(
      officialRow(),
      candidate({ resolution: 'UNRESOLVED', reasonCodes: ['MASTER_DATA_MISSING'] }),
    );
    expect(out.comparisonClass).toBe('MASTER_DATA_UNRESOLVED');
  });

  it('22. an evidence conflict is its own class', () => {
    const out = compareDay(officialRow(), candidate({ resolution: 'CONFLICT' }));
    expect(out.comparisonClass).toBe('EVIDENCE_CONFLICT');
  });

  it('23. a known legacy behaviour is reported as such, not as a defect', () => {
    const out = compareDay(
      officialRow({ status: 'PRESENT' }),
      candidate({ status: 'LATE' }),
      [{ code: 'LATE_EXEMPTION_SUPPRESSED_LATENESS', matches: true }],
    );
    expect(out.comparisonClass).toBe('LEGACY_BEHAVIOUR_DIFFERENCE');
    expect(out.reasonCodes).toContain('LATE_EXEMPTION_SUPPRESSED_LATENESS');
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('the Gate 5 report', () => {
  const day = (over: Partial<DayComparison> = {}): DayComparison => ({
    userId: 'emp-1', businessDate: '2026-09-14',
    comparisonClass: 'SAME', reasonCodes: [], unrecognised: null,
    candidateOnlyPenaltyUnits: 0, counted: true,
    ...over,
  });

  it('24. SAME % IS MEASURED OVER COMPARED DAYS, not over everything read', () => {
    const report = summariseComparison([
      ...Array.from({ length: 47 }, () => day()),
      day({ comparisonClass: 'POLICY_DIFFERENCE', counted: true }),
      day({ comparisonClass: 'POLICY_DIFFERENCE', counted: true }),
      day({ comparisonClass: 'LEGACY_VALUE_UNRECOGNISED', counted: false }),
    ]);
    expect(report.totalEligible).toBe(50);
    expect(report.compared).toBe(49);
    expect(report.same).toBe(47);
    expect(report.different).toBe(2);
    expect(report.legacyValueUnrecognised).toBe(1);
    // 47/49, not 47/50. Including the excluded day would move the headline by
    // an amount that says nothing about whether VNext agrees.
    expect(report.samePercent).toBe(95.92);
  });

  it('25. nothing compared reports null, not zero per cent', () => {
    const report = summariseComparison([day({ comparisonClass: 'LEGACY_VALUE_UNRECOGNISED', counted: false })]);
    expect(report.samePercent).toBeNull();
    expect(report.different).toBe(0);
  });

  it('26. classes come back commonest first with reason codes counted', () => {
    const report = summariseComparison([
      day({ comparisonClass: 'POLICY_DIFFERENCE', reasonCodes: ['LATE_RULE'] }),
      day({ comparisonClass: 'POLICY_DIFFERENCE', reasonCodes: ['LATE_RULE'] }),
      day({ comparisonClass: 'POLICY_DIFFERENCE', reasonCodes: ['PRESENCE_RULE'] }),
      day(),
    ]);
    expect(report.classes[0].comparisonClass).toBe('POLICY_DIFFERENCE');
    expect(report.classes[0].count).toBe(3);
    expect(report.classes[0].reasonCodes[0]).toEqual({ code: 'LATE_RULE', count: 2 });
  });

  it('27. EXAMPLES ARE IDS ONLY — no names, no PII', () => {
    const report = summariseComparison([
      day({ comparisonClass: 'POLICY_DIFFERENCE', userId: 'emp-9002', businessDate: '2026-09-15' }),
    ]);
    expect(report.classes[0].examples).toEqual(['emp-9002:2026-09-15']);
    for (const example of report.classes[0].examples) {
      expect(example).toMatch(/^[\w-]+:\d{4}-\d{2}-\d{2}$/);
    }
  });

  it('28. examples are capped so one class cannot dump the whole window', () => {
    const report = summariseComparison(
      Array.from({ length: 200 }, (_, i) =>
        day({ comparisonClass: 'POLICY_DIFFERENCE', userId: `emp-${i}` }),
      ),
    );
    expect(report.classes[0].count).toBe(200);
    expect(report.classes[0].examples).toHaveLength(5);
  });

  it('29. THE CANDIDATE PENALTY DISTRIBUTION IS REPORTED SEPARATELY', () => {
    const report = summariseComparison([
      day({ candidateOnlyPenaltyUnits: 0 }),
      day({ candidateOnlyPenaltyUnits: 3 }),
      day({ candidateOnlyPenaltyUnits: 3 }),
      day({ candidateOnlyPenaltyUnits: 5 }),
    ]);
    expect(report.candidateOnlyPenaltyDistribution).toEqual([
      { units: 0, count: 1 },
      { units: 3, count: 2 },
      { units: 5, count: 1 },
    ]);
    // And it did not affect the verdict: all four are SAME.
    expect(report.same).toBe(4);
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('no write path is reachable', () => {
  it('30. NEITHER AUDIT MODULE IMPORTS PRISMA, A FLAG, OR A PERSISTING CALL', () => {
    const { readFileSync } = require('fs');
    const { resolve } = require('path');
    for (const file of ['legacy-units-audit.ts', 'shadow-comparison.ts']) {
      const src: string = readFileSync(
        resolve(__dirname, '../../src/modules/platform/attendance/audit', file),
        'utf8',
      );
      const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
      expect({ file, m: code.match(/PrismaService|prisma\./) }).toEqual({ file, m: null });
      expect({ file, m: code.match(/evaluateAndPersist|\.create\(|\.update\(|\.delete\(/) })
        .toEqual({ file, m: null });
      expect({ file, m: code.match(/officialWriteEnabled|shadowEnabled|AppSetting/) })
        .toEqual({ file, m: null });
    }
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('the Gate 4 SQL and the strict converter cannot drift apart', () => {
  const SQL_PATH = 'scripts/audit/gate4-float-distribution.sql';

  const sql = (): string => {
    const { readFileSync } = require('fs');
    const { resolve } = require('path');
    return readFileSync(resolve(__dirname, '../..', SQL_PATH), 'utf8');
  };

  it('31. THE SQL IS READ-ONLY — no statement can write', () => {
    // The operator runs this against a restored copy, but a stray write here
    // would be a write against whatever database was connected.
    const body = sql().replace(/--[^\n]*/g, '');
    // ONE STATIC REGEX, NOT A TEMPLATE-BUILT ONE. The first version of this
    // guard built `new RegExp(`\b${verb}\b`)` -- and `\b` inside a template
    // literal is the BACKSPACE character, not a word boundary, so the pattern
    // was /\u0008UPDATE\u0008/ and matched nothing ever. It passed against an
    // SQL file with a real UPDATE in it. Mutation testing caught that; reading
    // it did not.
    const writes = /\b(UPDATE|INSERT|DELETE|DROP|TRUNCATE|ALTER|CREATE|GRANT|COPY)\b/i;
    expect(writes.test(body)).toBe(false);
    // Proves the pattern itself works, so a future edit cannot silently
    // neuter it again.
    expect(writes.test('UPDATE daily_attendance SET x = 0')).toBe(true);
    expect(writes.test('SELECT 1')).toBe(false);
  });

  it('32. THE TOLERANCE IN THE SQL IS THE TOLERANCE IN THE CODE', () => {
    // Derived from the constant, not hardcoded in the assertion: changing
    // UNIT_TOLERANCE without changing the SQL fails here rather than leaving
    // the two classifying production differently.
    const literal = UNIT_TOLERANCE.toExponential().replace('e-', 'e-');
    expect(sql()).toContain(literal);
    expect(sql()).not.toContain('1e-6');
  });

  it('33. THE RECOGNISED SET IN THE SQL IS THE SET IN THE CODE', () => {
    const expected = `(${RECOGNISED_UNITS.join(', ')})`;
    expect(sql()).toContain(expected);
    // And the SQL says IN/NOT IN against exactly that list everywhere it
    // classifies, so one stale copy cannot survive.
    const occurrences = sql().split(expected).length - 1;
    expect(occurrences).toBeGreaterThanOrEqual(4);
  });

  it('34. the SQL rejects the same four reasons the converter does', () => {
    const body = sql();
    for (const reason of ['NEGATIVE', 'NOT_A_SIXTH', 'EXCEEDS_ONE_DAY', 'UNSUPPORTED_FRACTION']) {
      expect({ reason, present: body.includes(reason) }).toEqual({ reason, present: true });
    }
  });

  it('35. the SQL reports exceptions by id and date, and selects no name or email', () => {
    const body = sql();
    expect(body).toMatch(/"userId"/);
    expect(body).not.toMatch(/\bu\.name\b|\bemail\b|\bphone\b/i);
  });

  it('36. the SQL splits exceptions by month-close state', () => {
    expect(sql()).toMatch(/attendance_month_closes/);
    expect(sql()).toMatch(/month_close_status/);
  });
});
