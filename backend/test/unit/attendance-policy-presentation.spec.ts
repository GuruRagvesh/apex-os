import {
  HALF_DAY_INCOMPLETE_NOTE,
  HALF_DAY_SESSION_LABEL,
  NO_ACTIONS,
  actionsOf,
  describePolicyError,
  durationLabel,
  fractionLabel,
  halfDayRules,
  isStaleError,
  ladderBands,
  lifecycleControls,
  presenceDisplay,
  type PolicyActions,
} from '../../../frontend/components/attendance/policy-presentation';

/**
 * How the settings screen presents a policy.
 *
 * EVERY FIXTURE AVOIDS THE PRODUCTION DEFAULT, for the reason that has now
 * produced four findings in this programme: a screen rendering 10:30 for a
 * policy configured at 10:47 looks entirely convincing, and a test using 10:30
 * cannot tell the two apart.
 */

// 09:17 / 10:47 / 11:41 / 13:52 — none of them defaults.
const POLICY = {
  officialStart: '09:17',
  flexiArrivalUntil: '10:47',
  lateArrivalUntil: '11:41',
  halfDayArrivalUntil: '13:52',
};

const actions = (over: Partial<PolicyActions> = {}): PolicyActions => ({
  canEdit: false,
  canApprove: false,
  canActivate: false,
  activationBlockedReason: null,
  activationMessage: null,
  ...over,
});

// ════════════════════════════════════════════════════════════════════════════
describe('authority is read, never re-derived', () => {
  it('1. ABSENT CAPABILITIES ARE NO CAPABILITIES', () => {
    // A response without `actions` must not be read as permission. Defaulting
    // open would show mutation controls to whoever the server declined to
    // describe.
    expect(actionsOf(undefined)).toEqual(NO_ACTIONS);
    expect(actionsOf(null)).toEqual(NO_ACTIONS);
    expect(actionsOf({} as any)).toEqual(NO_ACTIONS);
    expect(NO_ACTIONS.canEdit).toBe(false);
    expect(NO_ACTIONS.canActivate).toBe(false);
  });

  it('2. HR sees edit and approve, never activate', () => {
    const c = lifecycleControls(actions({ canEdit: true, canApprove: true }), 'DRAFT');
    expect(c.showEdit).toBe(true);
    expect(c.showApprove).toBe(true);
    expect(c.showActivate).toBe(false);
  });

  it('3. HR ON AN APPROVED POLICY SEES A STATE, NOT A DEAD BUTTON', () => {
    // A greyed-out Activate reads as a permission problem the reader might
    // solve. The truth is that somebody else has to do it, so the explanation
    // REPLACES the control rather than decorating it.
    const c = lifecycleControls(
      actions({
        activationBlockedReason: 'REQUIRES_ADMINISTRATOR',
        activationMessage: 'Approved — awaiting activation by an administrator.',
      }),
      'APPROVED',
    );
    expect(c.showActivate).toBe(false);
    expect(c.statusNote).toMatch(/awaiting activation by an administrator/i);
  });

  it('4. THE CREATOR ADMIN SEES THE OTHER-ADMINISTRATOR MESSAGE', () => {
    const c = lifecycleControls(
      actions({
        activationBlockedReason: 'CREATOR_CANNOT_ACTIVATE',
        activationMessage: 'Approved — requires activation by another authorised administrator.',
      }),
      'APPROVED',
    );
    expect(c.showActivate).toBe(false);
    expect(c.statusNote).toMatch(/another authorised administrator/i);
  });

  it('5. an eligible administrator sees the control and no note', () => {
    const c = lifecycleControls(actions({ canActivate: true }), 'APPROVED');
    expect(c.showActivate).toBe(true);
    expect(c.statusNote).toBeNull();
  });

  it('6. a Komal-shaped viewer sees nothing to click', () => {
    const c = lifecycleControls(NO_ACTIONS, 'DRAFT');
    expect(c).toMatchObject({ showEdit: false, showApprove: false, showActivate: false });
  });

  it('7. the note appears only where it means something', () => {
    // On an ACTIVE or SUPERSEDED version there is no activation to explain.
    for (const status of ['ACTIVE', 'SUPERSEDED', 'DRAFT']) {
      const c = lifecycleControls(
        actions({ activationBlockedReason: 'ALREADY_ACTIVE', activationMessage: 'x' }),
        status,
      );
      expect(c.statusNote).toBeNull();
    }
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('the arrival ladder is built from the policy in hand', () => {
  it('8. NON-DEFAULT BOUNDARIES RENDER EXACTLY', () => {
    const bands = ladderBands(POLICY);
    expect(bands.map((b) => [b.from, b.to])).toEqual([
      ['09:17', '10:47'],
      ['10:47', '11:41'],
      ['11:41', '13:52'],
      ['13:52', null],
    ]);
    // And nothing defaulted leaked in.
    const text = JSON.stringify(bands);
    for (const dflt of ['09:30', '10:30', '11:30', '14:00']) {
      expect(text).not.toContain(dflt);
    }
  });

  it('9. THE FINAL BAND IS OPEN-ENDED — there is no full-day cutoff', () => {
    // Anything after the half-day threshold IS a full day. A fifth boundary
    // would be a second place to change one number.
    const bands = ladderBands(POLICY);
    expect(bands).toHaveLength(4);
    expect(bands[3].label).toBe('Full day');
    expect(bands[3].to).toBeNull();
  });

  it('10. an incomplete policy renders no ladder rather than a wrong one', () => {
    expect(ladderBands({ ...POLICY, lateArrivalUntil: null })).toEqual([]);
    expect(ladderBands(null)).toEqual([]);
  });

  it('11. the descriptions quote the configured times', () => {
    const bands = ladderBands(POLICY);
    expect(bands[0].description).toContain('10:47');
    expect(bands[3].description).toContain('13:52');
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('units reach HR as fractions', () => {
  it('12. the whole scale, with NON-DEFAULT values in the middle', () => {
    expect(fractionLabel(1)).toBe('1/6 day');
    expect(fractionLabel(2)).toBe('1/3 day');
    expect(fractionLabel(3)).toBe('1/2 day');
    expect(fractionLabel(4)).toBe('2/3 day');
    expect(fractionLabel(5)).toBe('5/6 day');
    expect(fractionLabel(6)).toBe('1 day');
  });

  it('13. NO DECIMAL EVER REACHES A PERSON', () => {
    for (const units of [1, 2, 3, 4, 5, 6, 8]) {
      expect(fractionLabel(units)).not.toContain('.');
    }
    expect(fractionLabel(5)).not.toContain('0.83');
  });

  it('14. zero reads as no consequence, not as a number', () => {
    expect(fractionLabel(0)).toBe('No consequence');
  });

  it('15. durations are hours and minutes', () => {
    expect(durationLabel(525)).toBe('8h 45m');
    expect(durationLabel(540)).toBe('9h');
    expect(durationLabel(240)).toBe('4h');
    expect(durationLabel(null)).toBe('—');
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('required presence appears once, with its source', () => {
  it('16. resolved value and source label', () => {
    const d = presenceDisplay({
      resolvedRequiredPresenceMinutes: 525,
      requiredPresenceSource: 'SHIFT_POLICY',
      requiredPresenceReadOnly: true,
      requiredPresenceDiverges: false,
    });
    expect(d.value).toBe('8h 45m');
    expect(d.sourceLabel).toBe('Shift Policy');
    expect(d.readOnly).toBe(true);
    expect(d.warning).toBeNull();
  });

  it('17. DIVERGENCE IS WARNED ABOUT, NOT HIDDEN', () => {
    const d = presenceDisplay({
      resolvedRequiredPresenceMinutes: 525,
      requiredPresenceSource: 'SHIFT_POLICY',
      requiredPresenceDiverges: true,
    });
    expect(d.warning).toMatch(/disagree about required hours/i);
    expect(d.warning).toMatch(/locked until/i);
  });

  it('18. READ-ONLY IS THE DEFAULT, not something the payload must assert', () => {
    // A malformed or partial response must not accidentally unlock editing.
    expect(presenceDisplay({}).readOnly).toBe(true);
    expect(presenceDisplay(null).readOnly).toBe(true);
  });

  it('19. no raw column name is ever produced', () => {
    const d = presenceDisplay({
      resolvedRequiredPresenceMinutes: 525, requiredPresenceSource: 'ATTENDANCE_POLICY',
    });
    expect(JSON.stringify(d)).not.toContain('minimumWorkingMinutes');
    expect(d.sourceLabel).toBe('Attendance Policy');
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('half-day rules keep the repository meaning', () => {
  const HALF = {
    firstHalfInEarliest: '09:17',
    firstHalfInLatest: '10:47',
    firstHalfRequiredPresenceMinutes: 200,
    secondHalfInEarliest: '13:07',
    secondHalfInLatest: '13:37',
    secondHalfOutTime: '17:41',
  };

  it('20. THE LABELS SPELL OUT BOTH HALVES', () => {
    // FIRST_HALF means the employee WORKS the morning. That reads backwards on
    // a leave request, so the label says both halves rather than repeating an
    // enum half the readers will invert.
    expect(HALF_DAY_SESSION_LABEL.FIRST_HALF).toBe('Working first half · Leave second half');
    expect(HALF_DAY_SESSION_LABEL.SECOND_HALF).toBe('Working second half · Leave first half');
  });

  it('21. the label is never the bare enum', () => {
    for (const label of Object.values(HALF_DAY_SESSION_LABEL)) {
      expect(label).not.toBe('FIRST_HALF');
      expect(label).not.toBe('SECOND_HALF');
      expect(label).not.toMatch(/_/);
    }
  });

  it('22. THE ASYMMETRY IS STATED, NOT SMOOTHED OVER', () => {
    // First half is a duration; second half is an out time. Presenting both as
    // durations would be a tidier screen describing a system that does not
    // exist.
    const rules = halfDayRules(HALF);
    expect(rules[0].completionKind).toBe('DURATION');
    expect(rules[0].completion).toMatch(/present for 3h 20m/i);
    expect(rules[1].completionKind).toBe('OUT_TIME');
    expect(rules[1].completion).toMatch(/stay until 17:41/i);
  });

  it('23. and the second half never claims a duration', () => {
    const rules = halfDayRules(HALF);
    expect(rules[1].completion).not.toMatch(/present for|hours of|duration/i);
  });

  it('24. arrival windows come from the policy', () => {
    const rules = halfDayRules(HALF);
    expect(rules[0].arrivalWindow).toBe('09:17 – 10:47');
    expect(rules[1].arrivalWindow).toBe('13:07 – 13:37');
  });

  it('25. an incomplete worked half goes to review, and says no leave is taken', () => {
    expect(HALF_DAY_INCOMPLETE_NOTE).toMatch(/sent to HR for review/i);
    expect(HALF_DAY_INCOMPLETE_NOTE).toMatch(/no additional leave is deducted/i);
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('failures are explained, never disguised as success', () => {
  const err = (status: number, message?: string | string[]) =>
    ({ response: { status, data: message ? { message } : undefined } });

  it('26. a 403 says who owns this screen', () => {
    expect(describePolicyError(err(403))).toMatch(/HR and administrators/i);
  });

  it('27. A 409 TELLS THE READER TO RELOAD', () => {
    // Somebody else moved first. "Conflict" leaves them guessing; the useful
    // instruction is to look at what changed.
    const message = describePolicyError(err(409, 'This version must be activated by a different administrator.'));
    expect(message).toMatch(/different administrator/i);
    expect(message).toMatch(/refresh this page/i);
  });

  it('28. a 400 repeats the server’s own field-level reason', () => {
    const message = describePolicyError(err(400, ['lateArrivalUntil: Late arrival must end after the flexible arrival window, or the late band is empty.']));
    expect(message).toMatch(/late band is empty/i);
  });

  it('29. AN UNRECOGNISED FIELD IS TREATED AS STALENESS', () => {
    // The fail-closed rejection almost always means the tab is out of date.
    expect(isStaleError(err(400, 'Unrecognised field(s): lateArrvalUntil. Check the spelling, or refresh the page if it is out of date.'))).toBe(true);
    expect(isStaleError(err(409))).toBe(true);
    expect(isStaleError(err(400, 'lateArrivalUntil: must be a time like 09:30.'))).toBe(false);
  });

  it('30. a server error never claims anything changed', () => {
    expect(describePolicyError(err(500))).toMatch(/nothing was changed/i);
  });
});
