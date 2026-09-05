import {
  LADDER_FIELDS,
  PENALTY_FIELDS,
  PRESENCE_SOURCE_LABEL,
  PREVIEW_FIELDS,
  penaltyLabel,
  presenceDiverges,
  presenceLabel,
  previewChanges,
  resolveRequiredPresence,
  stackingExamples,
  validateLadder,
  validatePenalties,
} from '../../src/modules/platform/attendance/settings/attendance-policy-settings';

/**
 * The Attendance Settings control plane.
 *
 * EVERY FIXTURE HERE DELIBERATELY AVOIDS THE PRODUCTION DEFAULT.
 *
 * A test configured with 10:30, 11:30, 14:00, 540, 3, 2, 6 cannot tell whether
 * the code read the configuration or returned the constant it happens to match.
 * That trap has already produced three findings in this programme -- the
 * prior-financial-year accrual bound, a self-referential authority list, and a
 * hardcoded half-day duration -- so the values below are odd on purpose.
 */

// Nothing here is a default. 10:47, 11:41, 13:52, 525, 2, 4, 5, 1, 5.
const LADDER = {
  officialStart: '09:17',
  flexiArrivalUntil: '10:47',
  lateArrivalUntil: '11:41',
  halfDayArrivalUntil: '13:52',
};

const PENALTIES = {
  lateLoginPenaltyUnits: 2,
  halfDayArrivalPenaltyUnits: 4,
  fullDayPenaltyUnits: 5,
  presenceShortfallPenaltyUnits: 1,
  dailyMaximumPenaltyUnits: 5,
};

// ════════════════════════════════════════════════════════════════════════════
describe('the arrival ladder must be a ladder', () => {
  it('1. a well-ordered NON-DEFAULT ladder is accepted', () => {
    expect(validateLadder(LADDER)).toEqual([]);
  });

  it('2. there are four thresholds and no full-day cutoff', () => {
    // Everything after the half-day threshold is a full day, so a fifth field
    // would carry no information and become a second place to change one
    // boundary.
    expect([...LADDER_FIELDS]).toEqual([
      'officialStart', 'flexiArrivalUntil', 'lateArrivalUntil', 'halfDayArrivalUntil',
    ]);
    expect(LADDER_FIELDS as readonly string[]).not.toContain('fullDayArrivalUntil');
  });

  it('3. flexible arrival cannot end before the official start', () => {
    const problems = validateLadder({ ...LADDER, officialStart: '11:00' });
    expect(problems.map((p) => p.field)).toContain('flexiArrivalUntil');
  });

  it('4. START MAY EQUAL FLEXI — a company with no flexi window is legitimate', () => {
    // Refusing it would force HR to invent a one-minute window.
    expect(validateLadder({ ...LADDER, officialStart: '10:47' })).toEqual([]);
  });

  it('5. EQUAL THRESHOLDS MAKE AN EMPTY BAND, so later ones must strictly increase', () => {
    // flexi == late means the late band classifies nobody, silently.
    const problems = validateLadder({ ...LADDER, lateArrivalUntil: '10:47' });
    expect(problems.map((p) => p.field)).toContain('lateArrivalUntil');
    expect(problems[0].message).toMatch(/empty/i);
  });

  it('6. the half-day band cannot be empty either', () => {
    const problems = validateLadder({ ...LADDER, halfDayArrivalUntil: '11:41' });
    expect(problems.map((p) => p.field)).toContain('halfDayArrivalUntil');
  });

  it('7. an out-of-order ladder is refused, not reordered', () => {
    const problems = validateLadder({
      officialStart: '09:17', flexiArrivalUntil: '13:52',
      lateArrivalUntil: '11:41', halfDayArrivalUntil: '10:47',
    });
    expect(problems.length).toBeGreaterThan(0);
  });

  it('8. a malformed time is named, and stops further comparison', () => {
    const problems = validateLadder({ ...LADDER, lateArrivalUntil: 'half eleven' });
    expect(problems).toHaveLength(1);
    expect(problems[0].field).toBe('lateArrivalUntil');
    expect(problems[0].message).toMatch(/time like/i);
  });

  it('9. a partial draft validates only what it supplies', () => {
    expect(validateLadder({ flexiArrivalUntil: '10:47' })).toEqual([]);
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('penalties are bounded', () => {
  it('10. NON-DEFAULT penalty values are accepted', () => {
    expect(validatePenalties(PENALTIES)).toEqual([]);
  });

  it('11. a penalty above a full day is refused', () => {
    expect(validatePenalties({ lateLoginPenaltyUnits: 7 })).toHaveLength(1);
  });

  it('12. a negative penalty is refused', () => {
    expect(validatePenalties({ presenceShortfallPenaltyUnits: -1 })).toHaveLength(1);
  });

  it('13. A DAILY MAXIMUM OF ZERO WOULD MAKE EVERY CONSEQUENCE FREE', () => {
    // Not a policy anybody would state out loud, so it is refused rather than
    // stored as a valid configuration.
    expect(validatePenalties({ dailyMaximumPenaltyUnits: 0 })).toHaveLength(1);
    expect(validatePenalties({ dailyMaximumPenaltyUnits: 1 })).toEqual([]);
  });

  it('14. a zero penalty for an individual rule IS allowed', () => {
    // A company may decide lateness costs nothing without disabling the cap.
    expect(validatePenalties({ lateLoginPenaltyUnits: 0 })).toEqual([]);
  });

  it('15. a fractional penalty is refused, never rounded', () => {
    expect(validatePenalties({ lateLoginPenaltyUnits: 2.5 })).toHaveLength(1);
  });

  it('16. every penalty field is validated', () => {
    for (const field of PENALTY_FIELDS) {
      expect(validatePenalties({ [field]: 99 } as any)).toHaveLength(1);
    }
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('required presence has one answer and a stated source', () => {
  it('17. the shift policy wins, matching the existing evaluator', () => {
    // Reproduced rather than corrected: changing the precedence would change
    // what historical days mean.
    const r = resolveRequiredPresence(525, 540);
    expect(r.minutes).toBe(525);
    expect(r.source).toBe('SHIFT_POLICY');
  });

  it('18. the attendance policy answers when no shift value exists', () => {
    const r = resolveRequiredPresence(null, 512);
    expect(r.minutes).toBe(512);
    expect(r.source).toBe('ATTENDANCE_POLICY');
  });

  it('19. and the system fallback when neither does', () => {
    const r = resolveRequiredPresence(null, null);
    expect(r.minutes).toBe(540);
    expect(r.source).toBe('SYSTEM_FALLBACK');
  });

  it('20. IT IS READ-ONLY UNTIL ONE COLUMN IS MADE CANONICAL', () => {
    // Two editable controls would let somebody set two answers to one
    // question. Quietly picking a winner now would reinterpret history before
    // anybody has counted how often the two disagree.
    for (const args of [[525, 540], [null, 512], [null, null]] as const) {
      const r = resolveRequiredPresence(args[0], args[1]);
      expect(r.readOnly).toBe(true);
      expect(r.note).toMatch(/read-only/i);
      expect(r.note).toMatch(/single owner/i);
    }
  });

  it('21. divergence is reported, never silently reconciled', () => {
    expect(presenceDiverges(525, 540)).toBe(true);
    expect(presenceDiverges(540, 540)).toBe(false);
    // Absent is not disagreement.
    expect(presenceDiverges(null, 540)).toBe(false);
    expect(presenceDiverges(525, null)).toBe(false);
  });

  it('22. every source has a label HR would recognise', () => {
    expect(PRESENCE_SOURCE_LABEL.SHIFT_POLICY).toBe('Shift Policy');
    expect(PRESENCE_SOURCE_LABEL.ATTENDANCE_POLICY).toBe('Attendance Policy');
    expect(PRESENCE_SOURCE_LABEL.SYSTEM_FALLBACK).toBe('System default');
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('numbers are shown as HR reads them', () => {
  it('23. units are fractions of a day, never decimals', () => {
    expect(penaltyLabel(2)).toBe('1/3 day');
    expect(penaltyLabel(3)).toBe('1/2 day');
    expect(penaltyLabel(5)).toBe('5/6 day');
    expect(penaltyLabel(6)).toBe('1 day');
    expect(penaltyLabel(5)).not.toContain('.');
    expect(penaltyLabel(5)).not.toContain('0.83');
  });

  it('24. no consequence reads as no consequence, not as zero', () => {
    expect(penaltyLabel(0)).toBe('No consequence');
  });

  it('25. minutes read as hours and minutes', () => {
    expect(presenceLabel(525)).toBe('8h 45m');
    expect(presenceLabel(540)).toBe('9h');
    expect(presenceLabel(45)).toBe('45m');
    expect(presenceLabel(null)).toBe('—');
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('the stacking rule is shown, not left to be inferred', () => {
  it('26. worked examples come FROM THE DRAFT, not from constants', () => {
    // With these non-default numbers: late 2 + shortfall 1 = 3 = 1/2 day.
    const examples = stackingExamples(PENALTIES);
    expect(examples[0].outcome).toBe('1/3 day');          // late alone = 2
    expect(examples[1].outcome).toContain('1/2 day');     // 2 + 1 = 3
    expect(examples[1].outcome).toMatch(/add up/i);
  });

  it('27. THE CAP IS VISIBLE WHEN IT BITES', () => {
    // full 5 + shortfall 1 = 6 raw, capped to the configured maximum of 5.
    const examples = stackingExamples(PENALTIES);
    expect(examples[2].outcome).toContain('5/6 day');
    expect(examples[2].outcome).toMatch(/capped/i);
  });

  it('28. and is not claimed when it does not', () => {
    const roomy = { ...PENALTIES, dailyMaximumPenaltyUnits: 6 };
    const examples = stackingExamples(roomy);
    expect(examples[2].outcome).not.toMatch(/capped/i);
  });

  it('29. the production defaults produce management’s worked example', () => {
    // The one place defaults are used deliberately: proving the shipped
    // configuration says what management said it says.
    const defaults = {
      lateLoginPenaltyUnits: 3, presenceShortfallPenaltyUnits: 2,
      fullDayPenaltyUnits: 6, dailyMaximumPenaltyUnits: 6,
    };
    expect(stackingExamples(defaults)[1].outcome).toContain('5/6 day');
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('the change preview', () => {
  const current = { ...LADDER, ...PENALTIES, compOffExpiryDays: 30 };

  it('30. only fields that MOVED appear', () => {
    const changes = previewChanges(current, { ...current, flexiArrivalUntil: '10:52' });
    expect(changes).toHaveLength(1);
    expect(changes[0].label).toBe('Flexible arrival until');
    expect(changes[0].from).toBe('10:47');
    expect(changes[0].to).toBe('10:52');
  });

  it('31. an unchanged draft previews nothing', () => {
    expect(previewChanges(current, { ...current })).toEqual([]);
  });

  it('32. UNITS ARE SHOWN AS FRACTIONS IN THE DIFF TOO', () => {
    // The moment somebody approves a change is the worst moment to show them a
    // raw integer they have to convert in their head.
    const changes = previewChanges(current, { ...current, lateLoginPenaltyUnits: 3 });
    expect(changes[0].from).toBe('1/3 day');
    expect(changes[0].to).toBe('1/2 day');
  });

  it('33. a field HR does not recognise is not previewed', () => {
    // Internal columns must not leak into an approval screen.
    const changes = previewChanges(current, { ...current, sourceFingerprint: 'abc' } as any);
    expect(changes).toEqual([]);
  });

  it('34. no raw column name reaches the preview', () => {
    const changes = previewChanges(current, {
      ...current, lateArrivalUntil: '11:55', dailyMaximumPenaltyUnits: 6,
    });
    for (const c of changes) {
      expect(c.label).not.toMatch(/Units$|Until$|[a-z][A-Z]/);
    }
  });

  it('35. every previewable field carries a human label and a formatter', () => {
    for (const [field, meta] of Object.entries(PREVIEW_FIELDS)) {
      expect(meta.label.length).toBeGreaterThan(2);
      expect(meta.label).not.toBe(field);
      expect(typeof meta.format).toBe('function');
    }
  });

  it('36. an absent previous value reads as a dash, not as undefined', () => {
    const changes = previewChanges({}, { flexiArrivalUntil: '10:47' });
    expect(changes[0].from).toBe('—');
    expect(changes[0].to).toBe('10:47');
  });
});
