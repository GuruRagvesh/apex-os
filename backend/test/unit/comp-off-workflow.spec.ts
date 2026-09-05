import {
  COMP_OFF_UNIT_NOTE,
  addDays,
  claimEligibility,
  defaultExpiry,
  expiryCeiling,
  mayDecide,
  mayExtend,
  mayTransition,
  type CompOffValidityPolicy,
  type DecisionActor,
} from '../../src/modules/operations/leave/comp-off-workflow';

/**
 * Comp off authority and validity.
 *
 * The policy fixture is deliberately NOT the shipped default. Production is
 * 30/60; these are 21/45, so a hardcoded default cannot pass for a
 * configuration lookup.
 */

const POLICY: CompOffValidityPolicy = {
  defaultValidityDays: 21,
  maximumTotalValidityDays: 45,
};

const GRANTED = new Date(Date.UTC(2026, 8, 5)); // 5 September 2026

const employee = { employeeId: 'emp-1', reportingManagerId: 'mgr-1' };
const actor = (id: string, over: Partial<DecisionActor> = {}): DecisionActor => ({
  id, isAdmin: false, isHrOrAdmin: false, ...over,
});

const MANAGER = actor('mgr-1');
const OTHER_MANAGER = actor('mgr-2');
const ADMIN = actor('adm-1', { isAdmin: true, isHrOrAdmin: true });
const HR = actor('hr-1', { isHrOrAdmin: true });
const OPERATOR = actor('komal');

// ════════════════════════════════════════════════════════════════════════════
describe('nobody decides their own comp off', () => {
  it('1. THE EMPLOYEE CANNOT APPROVE THEIR OWN REQUEST', () => {
    const v = mayDecide(actor('emp-1'), employee, 'APPROVE_REQUEST');
    expect(v.allowed).toBe(false);
    expect(v.refusal).toBe('SELF_DECISION');
  });

  it('2. NOT EVEN WHEN THEY ARE THEIR OWN MANAGER', () => {
    // A data accident, and it must not become authority.
    const v = mayDecide(actor('emp-1'), { employeeId: 'emp-1', reportingManagerId: 'emp-1' },
      'APPROVE_REQUEST');
    expect(v.refusal).toBe('SELF_DECISION');
  });

  it('3. NOT EVEN AS AN ADMINISTRATOR, ON EITHER DECISION', () => {
    // Otherwise the safeguard evaporates for exactly the people with the most
    // authority.
    const self = { employeeId: 'adm-1', reportingManagerId: 'mgr-1' };
    expect(mayDecide(ADMIN, self, 'APPROVE_REQUEST').refusal).toBe('SELF_DECISION');
    expect(mayDecide(ADMIN, self, 'APPROVE_EXTENSION').refusal).toBe('SELF_DECISION');
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('approval belongs to the direct manager', () => {
  it('4. the reporting manager may approve', () => {
    expect(mayDecide(MANAGER, employee, 'APPROVE_REQUEST').allowed).toBe(true);
  });

  it('5. AN UNRELATED MANAGER MAY NOT', () => {
    const v = mayDecide(OTHER_MANAGER, employee, 'APPROVE_REQUEST');
    expect(v.allowed).toBe(false);
    expect(v.refusal).toBe('NOT_THE_MANAGER');
  });

  it('6. an administrator may NOT approve the initial request', () => {
    // The decision belongs to the person who knows whether the work was done.
    // Extension is where administrative authority was granted, not approval.
    expect(mayDecide(ADMIN, employee, 'APPROVE_REQUEST').allowed).toBe(false);
  });

  it('7. HR MAY NOT APPROVE EITHER — HR is notified, not consulted', () => {
    expect(mayDecide(HR, employee, 'APPROVE_REQUEST').allowed).toBe(false);
    expect(mayDecide(HR, employee, 'APPROVE_EXTENSION').allowed).toBe(false);
  });

  it('8. a data operator may not', () => {
    expect(mayDecide(OPERATOR, employee, 'APPROVE_REQUEST').allowed).toBe(false);
  });

  it('9. NO MANAGER ON RECORD IS ITS OWN ANSWER', () => {
    // Distinct from "you are not the manager": HR must fix master data, and
    // saying the wrong one sends somebody to argue with the wrong person.
    const v = mayDecide(MANAGER, { employeeId: 'emp-1', reportingManagerId: null },
      'APPROVE_REQUEST');
    expect(v.refusal).toBe('NO_MANAGER_CONFIGURED');
    expect(v.reason).toMatch(/HR must set one/i);
  });

  it('10. an absent actor decides nothing', () => {
    expect(mayDecide(null, employee, 'APPROVE_REQUEST').refusal).toBe('NOT_AUTHORISED');
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('extension additionally admits an administrator', () => {
  it('11. an administrator may approve an extension', () => {
    // A credit may need extending long after the approving manager has moved on.
    expect(mayDecide(ADMIN, employee, 'APPROVE_EXTENSION').allowed).toBe(true);
  });

  it('12. and so may the manager', () => {
    expect(mayDecide(MANAGER, employee, 'APPROVE_EXTENSION').allowed).toBe(true);
  });

  it('13. but an unrelated non-admin manager still may not', () => {
    expect(mayDecide(OTHER_MANAGER, employee, 'APPROVE_EXTENSION').allowed).toBe(false);
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('a request is decided once', () => {
  it('14. pending may become approved or rejected', () => {
    expect(mayTransition('PENDING', 'APPROVED')).toBe(true);
    expect(mayTransition('PENDING', 'REJECTED')).toBe(true);
  });

  it('15. AN APPROVED REQUEST NEVER BECOMES REJECTED', () => {
    // A credit has already been granted against it; reversing the request
    // without reversing the credit leaves an entitlement nothing accounts for.
    expect(mayTransition('APPROVED', 'REJECTED')).toBe(false);
    expect(mayTransition('REJECTED', 'APPROVED')).toBe(false);
    expect(mayTransition('APPROVED', 'APPROVED')).toBe(false);
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('validity is measured in days, from the grant', () => {
  it('16. THE UNIT IS DAYS AND THE DISCREPANCY IS RECORDED', () => {
    // The shipped schema is compOffExpiryDays. Management says "one month".
    // Those coincide only for a 30-day month, and changing the unit would move
    // the expiry of every credit already granted.
    expect(COMP_OFF_UNIT_NOTE).toMatch(/DAYS/);
    expect(COMP_OFF_UNIT_NOTE).toMatch(/coincide only/i);
  });

  it('17. default expiry uses the CONFIGURED days, not 30', () => {
    // 5 Sep + 21 = 26 Sep.
    expect(defaultExpiry(GRANTED, POLICY).toISOString().slice(0, 10)).toBe('2026-09-26');
  });

  it('18. THE CEILING IS MEASURED FROM THE GRANT DATE', () => {
    // 5 Sep + 45 = 20 Oct.
    expect(expiryCeiling(GRANTED, POLICY).toISOString().slice(0, 10)).toBe('2026-10-20');
  });

  it('19. and the configured maximum is read, not assumed', () => {
    const wider = { ...POLICY, maximumTotalValidityDays: 60 };
    expect(expiryCeiling(GRANTED, wider).toISOString().slice(0, 10)).toBe('2026-11-04');
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('extension cannot outrun the ceiling', () => {
  const credit = (over: any = {}) => ({
    status: 'AVAILABLE',
    grantedOn: GRANTED,
    currentExpiry: defaultExpiry(GRANTED, POLICY), // 26 Sep
    ...over,
  });

  it('20. a later date within the ceiling is allowed', () => {
    const v = mayExtend(credit(), new Date(Date.UTC(2026, 9, 10)), POLICY); // 10 Oct
    expect(v.allowed).toBe(true);
  });

  it('21. the ceiling date ITSELF is allowed', () => {
    const v = mayExtend(credit(), new Date(Date.UTC(2026, 9, 20)), POLICY); // 20 Oct
    expect(v.allowed).toBe(true);
  });

  it('22. ONE DAY BEYOND IS REFUSED', () => {
    const v = mayExtend(credit(), new Date(Date.UTC(2026, 9, 21)), POLICY); // 21 Oct
    expect(v.allowed).toBe(false);
    expect(v.refusal).toBe('BEYOND_MAXIMUM_VALIDITY');
    expect(v.reason).toMatch(/2026-10-20/);
    expect(v.reason).toMatch(/45 days from the date it was granted/i);
  });

  it('23. REPEATED EXTENSIONS CANNOT WALK PAST THE CEILING', () => {
    // The mistake this guards: computing the ceiling from the CURRENT expiry
    // would move the baseline each time, and a credit could be extended
    // forever one step at a time.
    let expiry = defaultExpiry(GRANTED, POLICY);       // 26 Sep
    for (const target of [Date.UTC(2026, 9, 5), Date.UTC(2026, 9, 15), Date.UTC(2026, 9, 20)]) {
      const v = mayExtend(credit({ currentExpiry: expiry }), new Date(target), POLICY);
      expect(v.allowed).toBe(true);
      expiry = new Date(target);
    }
    // Now at the ceiling. Nothing further is possible.
    const past = mayExtend(credit({ currentExpiry: expiry }),
      new Date(Date.UTC(2026, 9, 21)), POLICY);
    expect(past.allowed).toBe(false);
    expect(past.refusal).toBe('BEYOND_MAXIMUM_VALIDITY');
  });

  it('24. an extension must move FORWARD', () => {
    const v = mayExtend(credit(), new Date(Date.UTC(2026, 8, 20)), POLICY); // 20 Sep, earlier
    expect(v.refusal).toBe('NOT_LATER_THAN_CURRENT');
  });

  it('25. AN EXTENSION TO THE SAME DATE IS NOT AN EXTENSION', () => {
    // Recording one would put a decision in the audit trail that had no effect.
    const v = mayExtend(credit(), defaultExpiry(GRANTED, POLICY), POLICY);
    expect(v.refusal).toBe('NOT_LATER_THAN_CURRENT');
  });

  it('26. a spent credit cannot be extended', () => {
    // Lengthening its life would imply it could be spent again.
    expect(mayExtend(credit({ status: 'USED' }), new Date(Date.UTC(2026, 9, 10)), POLICY).refusal)
      .toBe('CREDIT_ALREADY_USED');
  });

  it('27. nor an expired or cancelled one', () => {
    expect(mayExtend(credit({ status: 'EXPIRED' }), new Date(Date.UTC(2026, 9, 10)), POLICY).refusal)
      .toBe('CREDIT_EXPIRED');
    expect(mayExtend(credit({ status: 'CANCELLED' }), new Date(Date.UTC(2026, 9, 10)), POLICY).refusal)
      .toBe('CREDIT_CANCELLED');
  });

  it('28. a malformed date is refused, never coerced', () => {
    expect(mayExtend(credit(), new Date('not a date'), POLICY).refusal).toBe('MALFORMED_DATE');
  });

  it('29. every verdict carries the ceiling, so a screen can explain itself', () => {
    for (const status of ['AVAILABLE', 'USED', 'EXPIRED']) {
      const v = mayExtend(credit({ status }), new Date(Date.UTC(2026, 9, 10)), POLICY);
      expect(v.ceiling.toISOString().slice(0, 10)).toBe('2026-10-20');
    }
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('the claimed day must fall inside employment', () => {
  const joined = new Date(Date.UTC(2026, 5, 15));
  const left = new Date(Date.UTC(2026, 8, 30));

  it('30. a day before joining cannot earn a comp off', () => {
    expect(claimEligibility(new Date(Date.UTC(2026, 5, 14)), joined, null)).toBe('BEFORE_JOINING');
  });

  it('31. nor one after leaving', () => {
    expect(claimEligibility(new Date(Date.UTC(2026, 9, 1)), joined, left)).toBe('AFTER_LEAVING');
  });

  it('32. both boundary days are working days', () => {
    expect(claimEligibility(joined, joined, left)).toBeNull();
    expect(claimEligibility(left, joined, left)).toBeNull();
  });

  it('33. a missing joining date is a master-data problem, not a licence', () => {
    expect(claimEligibility(new Date(Date.UTC(2026, 5, 20)), null, null))
      .toBe('UNKNOWN_JOINING_DATE');
  });

  it('34. an ordinary day for a current employee is fine', () => {
    expect(claimEligibility(new Date(Date.UTC(2026, 7, 1)), joined, null)).toBeNull();
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('day arithmetic', () => {
  it('35. adding days crosses month ends correctly', () => {
    // 5 Aug + 30 = 4 Sep, NOT 5 Sep. Precisely why the unit is worth naming.
    expect(addDays(new Date(Date.UTC(2026, 7, 5)), 30).toISOString().slice(0, 10))
      .toBe('2026-09-04');
  });

  it('36. and leap days', () => {
    expect(addDays(new Date(Date.UTC(2028, 1, 20)), 10).toISOString().slice(0, 10))
      .toBe('2028-03-01');
  });
});
