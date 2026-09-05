import { BadRequestException, ForbiddenException } from '@nestjs/common';
import {
  AttendancePolicyAdminService,
  FORBIDDEN_INPUT_FIELDS,
  POLICY_BUSINESS_FIELDS,
  describeRejection,
  sanitisePolicyInput,
} from '../../src/modules/platform/attendance/settings/attendance-policy-admin.service';
import { AccessPolicyService } from '../../src/common/services/access-policy.service';

/**
 * Who may change the company's attendance policy.
 *
 * AUTHORITY IS ASSERTED AT THE SERVICE, and these tests exercise the service
 * rather than a route. A guard on a controller protects one path; the next
 * internal caller, or the next route somebody adds, protects nothing.
 *
 * The first test is the one this service was written around.
 */

// A policy-version double that records what it was asked to do. The lifecycle
// itself is PolicyVersionService's and is tested there; what matters here is
// whether it is reached at all, and with what.
function makeService(over: { current?: any } = {}) {
  const calls: Array<{ method: string; args: any[] }> = [];
  const record = (method: string) => (...args: any[]) => {
    calls.push({ method, args });
    return Promise.resolve({ id: 'draft-1', effectiveFrom: '2026-10-01' });
  };

  const policyVersions: any = {
    resolveById: jest.fn(async () => over.current ?? CURRENT),
    createNextVersion: jest.fn(record('createNextVersion')),
    updateDraft: jest.fn(record('updateDraft')),
    approve: jest.fn(record('approve')),
    activate: jest.fn(record('activate')),
  };

  const service = new AttendancePolicyAdminService(
    // isHrOrAdmin is pure -- role name plus the isHR flag. No database.
    new AccessPolicyService({} as any),
    policyVersions,
    { log: jest.fn(async () => undefined) } as any,
  );
  return { service, policyVersions, calls };
}

// Deliberately NOT the production defaults.
const CURRENT = {
  id: 'v1',
  officialStart: '09:17',
  flexiArrivalUntil: '10:47',
  lateArrivalUntil: '11:41',
  halfDayArrivalUntil: '13:52',
  lateLoginPenaltyUnits: 2,
  halfDayArrivalPenaltyUnits: 4,
  fullDayPenaltyUnits: 5,
  presenceShortfallPenaltyUnits: 1,
  dailyMaximumPenaltyUnits: 5,
  minimumWorkingMinutes: 525,
};

const role = (name: string) => ({ name });

const KOMAL = {
  id: 'u-komal',
  role: role('TEAM_LEAD'),
  isHR: false,
  isAttendanceDataOperator: true,
};
const HR = { id: 'u-hr', role: role('TEAM_LEAD'), isHR: true };
const ADMIN = { id: 'u-admin', role: role('ADMIN'), isHR: false };
const SUPER = { id: 'u-super', role: role('SUPER_ADMIN'), isHR: false };
const TEAM_LEAD = { id: 'u-tl', role: role('TEAM_LEAD'), isHR: false };
const EMPLOYEE = { id: 'u-emp', role: role('EMPLOYEE'), isHR: false };
const MANAGER = { id: 'u-mgr', role: role('MANAGER'), isHR: false };

const DRAFT_INPUT = { fromVersionId: 'v1', effectiveFrom: '2026-10-01' };

// ════════════════════════════════════════════════════════════════════════════
describe('the Data Operator capability is not policy authority', () => {
  it('1. KOMAL-SHAPED USER IS REFUSED EVERY POLICY MUTATION', () => {
    // TEAM_LEAD, isAttendanceDataOperator true, isHR false.
    //
    // That flag grants authority to prepare and preview an attendance import.
    // Letting it also decide the company's late-arrival penalty would turn an
    // operational convenience into policy authority.
    const { service } = makeService();
    expect(() => service.assertMayAdministerPolicy(KOMAL)).toThrow(ForbiddenException);
  });

  it('2. and is refused at each lifecycle entry point, not just the guard', async () => {
    const { service, policyVersions } = makeService();
    await expect(service.createDraft(KOMAL, DRAFT_INPUT)).rejects.toThrow(ForbiddenException);
    await expect(service.updateDraft(KOMAL, 'd1', {})).rejects.toThrow(ForbiddenException);
    await expect(service.approveDraft(KOMAL, 'd1')).rejects.toThrow(ForbiddenException);
    await expect(service.activateDraft(KOMAL, 'd1')).rejects.toThrow(ForbiddenException);

    // AND NOTHING REACHED THE LIFECYCLE. A refusal that still called through
    // would be a refusal in the response only.
    expect(policyVersions.createNextVersion).not.toHaveBeenCalled();
    expect(policyVersions.updateDraft).not.toHaveBeenCalled();
    expect(policyVersions.approve).not.toHaveBeenCalled();
    expect(policyVersions.activate).not.toHaveBeenCalled();
  });

  it('3. the operator flag is never consulted, in either direction', () => {
    const { service } = makeService();
    // Adding the flag does not grant authority...
    expect(() => service.assertMayAdministerPolicy({ ...TEAM_LEAD, isAttendanceDataOperator: true } as any))
      .toThrow(ForbiddenException);
    // ...and removing it does not take HR's away.
    expect(() => service.assertMayAdministerPolicy({ ...HR, isAttendanceDataOperator: false } as any))
      .not.toThrow();
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('who else is refused', () => {
  it('4. a plain team lead', () => {
    const { service } = makeService();
    expect(() => service.assertMayAdministerPolicy(TEAM_LEAD)).toThrow(ForbiddenException);
  });

  it('5. an employee', () => {
    const { service } = makeService();
    expect(() => service.assertMayAdministerPolicy(EMPLOYEE)).toThrow(ForbiddenException);
  });

  it('6. A MANAGER — Comp Off approval is not attendance policy authority', () => {
    // Managers approve comp-off requests. That is a different job from deciding
    // what a late arrival costs the whole company.
    const { service } = makeService();
    expect(() => service.assertMayAdministerPolicy(MANAGER)).toThrow(ForbiddenException);
  });

  it('7. and nobody at all', () => {
    const { service } = makeService();
    expect(() => service.assertMayAdministerPolicy({} as any)).toThrow(ForbiddenException);
    expect(() => service.assertMayAdministerPolicy(null as any)).toThrow(ForbiddenException);
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('who is allowed', () => {
  it('8. HR, by the flag rather than by a role name', () => {
    const { service } = makeService();
    expect(() => service.assertMayAdministerPolicy(HR)).not.toThrow();
  });

  it('9. administrators and super administrators', () => {
    const { service } = makeService();
    expect(() => service.assertMayAdministerPolicy(ADMIN)).not.toThrow();
    expect(() => service.assertMayAdministerPolicy(SUPER)).not.toThrow();
  });

  it('10. and they actually reach the lifecycle', async () => {
    const { service, policyVersions } = makeService();
    await service.createDraft(HR, { ...DRAFT_INPUT, lateLoginPenaltyUnits: 3 });
    expect(policyVersions.createNextVersion).toHaveBeenCalledTimes(1);
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('a request cannot supply what it does not own', () => {
  it('11. LIFECYCLE STATE CANNOT BE SMUGGLED IN', () => {
    // A payload must not be able to declare itself active.
    const { data, refused, unknown } = sanitisePolicyInput({
      lateLoginPenaltyUnits: 2, status: 'ACTIVE', version: 9,
    });
    expect(refused).toEqual(expect.arrayContaining(['status', 'version']));
    expect(unknown).toEqual([]);
    expect(data).not.toHaveProperty('status');
    expect(data.lateLoginPenaltyUnits).toBe(2);
  });

  it('12. nor provenance, nor identity', () => {
    const { refused } = sanitisePolicyInput({
      id: 'x', createdById: 'y', approvedById: 'z', approvedAt: 'now',
      supersededById: 'w', policyKey: 'k', sourceFingerprint: 'f',
    });
    for (const field of ['id', 'createdById', 'approvedById', 'approvedAt',
      'supersededById', 'policyKey', 'sourceFingerprint']) {
      expect(refused).toContain(field);
    }
  });

  it('13. NOR THE SETTLEMENT SCOPE', () => {
    // Emergency leave is never consumed automatically. The database has a CHECK
    // as final defence; this refuses the attempt before it gets that far, so
    // the caller is told rather than meeting a constraint error.
    const { refused } = sanitisePolicyInput({ automaticSettlementScope: 'CASUAL_THEN_EMERGENCY' });
    expect(refused).toContain('automaticSettlementScope');
  });

  it('14. a forbidden field is REFUSED, not silently dropped', async () => {
    // Silently dropping would let a caller believe a lifecycle change had been
    // requested and accepted.
    const { service } = makeService();
    await expect(
      service.createDraft(HR, { ...DRAFT_INPUT, status: 'ACTIVE' } as any),
    ).rejects.toThrow(BadRequestException);
  });

  it('15. A TYPO IS REJECTED, NOT QUIETLY IGNORED', () => {
    // The reason this endpoint fails closed. One transposed letter would
    // otherwise return success, change nothing, and leave HR believing the
    // company's late cutoff had moved.
    const result = sanitisePolicyInput({ lateArrvalUntil: '10:47' });
    expect(result.unknown).toEqual(['lateArrvalUntil']);
    expect(result.data).toEqual({});
    expect(describeRejection(result)[0]).toMatch(/check the spelling/i);
  });

  it('15b. and a typo fails the whole save rather than half of it', async () => {
    const { service, policyVersions } = makeService();
    await expect(
      service.updateDraft(HR, 'd1', { lateArrivalUntil: '11:55', lateArrvalUntil: '10:47' }),
    ).rejects.toThrow(BadRequestException);
    // The correctly-spelled sibling must not have been applied on its own.
    expect(policyVersions.updateDraft).not.toHaveBeenCalled();
  });

  it('15c. an unknown future field is rejected too', async () => {
    const { service } = makeService();
    await expect(service.updateDraft(HR, 'd1', { someFutureField: 1 } as any))
      .rejects.toThrow(BadRequestException);
  });

  it('15d. UNKNOWN AND FORBIDDEN GET DIFFERENT SENTENCES', () => {
    // "Check the spelling" and "you cannot set that" are different problems and
    // a caller can only act on the right one.
    const result = sanitisePolicyInput({ status: 'ACTIVE', lateArrvalUntil: '10:47' });
    const messages = describeRejection(result);
    expect(messages).toHaveLength(2);
    expect(messages[0]).toMatch(/cannot be set directly/i);
    expect(messages[1]).toMatch(/unrecognised/i);
  });

  it('16. required presence is NOT a business field a client may set', () => {
    // Two columns still hold it and neither is canonical yet.
    expect(POLICY_BUSINESS_FIELDS as readonly string[]).not.toContain('minimumWorkingMinutes');
    const result = sanitisePolicyInput({ minimumWorkingMinutes: 400 });
    expect(result.data).toEqual({});
    // Not settable, and the caller is told rather than left guessing.
    expect([...result.refused, ...result.unknown]).toContain('minimumWorkingMinutes');
  });

  it('17. the two lists never overlap', () => {
    for (const field of FORBIDDEN_INPUT_FIELDS) {
      expect(POLICY_BUSINESS_FIELDS as readonly string[]).not.toContain(field);
    }
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('a draft is validated as a whole, not as a patch', () => {
  it('18. A PATCH IS ONLY COHERENT AGAINST WHAT IT LANDS ON', () => {
    // Moving the late cutoff to 10:00 is fine in isolation and invalid against
    // a flexi window ending at 10:47. Validating the patch alone would accept
    // it and leave a late band that classifies nobody.
    const { service } = makeService();
    expect(() => service.assertCoherent({ ...CURRENT, lateArrivalUntil: '10:00' }))
      .toThrow(BadRequestException);
  });

  it('19. and the merge is what reaches validation', async () => {
    const { service } = makeService();
    await expect(service.updateDraft(HR, 'd1', { lateArrivalUntil: '10:00' }))
      .rejects.toThrow(BadRequestException);
  });

  it('20. a coherent NON-DEFAULT change is accepted', async () => {
    const { service, policyVersions } = makeService();
    await service.updateDraft(HR, 'd1', { lateArrivalUntil: '11:55' });
    expect(policyVersions.updateDraft).toHaveBeenCalledWith(
      'ATTENDANCE_POLICY', 'd1', { lateArrivalUntil: '11:55' },
    );
  });

  it('21. a zero daily cap is refused; a zero individual penalty is not', async () => {
    const { service } = makeService();
    await expect(service.updateDraft(HR, 'd1', { dailyMaximumPenaltyUnits: 0 }))
      .rejects.toThrow(BadRequestException);
    await expect(service.updateDraft(HR, 'd1', { lateLoginPenaltyUnits: 0 }))
      .resolves.toBeDefined();
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('non-default values survive end to end', () => {
  it('22. exactly what was submitted reaches the lifecycle', async () => {
    const { service, policyVersions } = makeService();
    const submitted = {
      flexiArrivalUntil: '10:47',
      lateArrivalUntil: '11:41',
      halfDayArrivalUntil: '13:52',
      lateLoginPenaltyUnits: 2,
      halfDayArrivalPenaltyUnits: 4,
      fullDayPenaltyUnits: 5,
      presenceShortfallPenaltyUnits: 1,
      dailyMaximumPenaltyUnits: 5,
    };

    await service.createDraft(HR, { ...DRAFT_INPUT, ...submitted });

    const [, , data, actor, effectiveFrom] = policyVersions.createNextVersion.mock.calls[0];
    expect(data).toEqual(submitted);
    expect(actor).toEqual({ userId: 'u-hr', role: 'TEAM_LEAD' });
    expect(effectiveFrom).toBe('2026-10-01');
  });

  it('23. the effective date is passed through, never invented', async () => {
    const { service, policyVersions } = makeService();
    await service.createDraft(ADMIN, { fromVersionId: 'v1', effectiveFrom: '2027-04-01' });
    expect(policyVersions.createNextVersion.mock.calls[0][4]).toBe('2027-04-01');
  });

  it('24. a draft with no effective date is refused', async () => {
    const { service } = makeService();
    await expect(service.createDraft(HR, { fromVersionId: 'v1' } as any))
      .rejects.toThrow(BadRequestException);
  });

  it('25. a draft with no source version is refused', async () => {
    // Derived, never blank: a draft built from only the submitted fields would
    // silently blank everything HR did not touch.
    const { service } = makeService();
    await expect(service.createDraft(HR, { effectiveFrom: '2026-10-01' } as any))
      .rejects.toThrow(BadRequestException);
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('required presence is reported, not edited', () => {
  it('26. one number, with its source', () => {
    const { service } = makeService();
    const described = service.describePolicy(CURRENT, 500);
    expect(described.resolvedRequiredPresenceMinutes).toBe(500);
    expect(described.requiredPresenceSource).toBe('SHIFT_POLICY');
    expect(described.requiredPresenceReadOnly).toBe(true);
  });

  it('27. divergence between the two owners is surfaced', () => {
    const { service } = makeService();
    expect(service.describePolicy(CURRENT, 500).requiredPresenceDiverges).toBe(true);
    expect(service.describePolicy(CURRENT, 525).requiredPresenceDiverges).toBe(false);
  });

  it('28. the stacking preview comes from the policy in hand', () => {
    const { service } = makeService();
    // late 2 + shortfall 1 = 3 = 1/2 day, from THESE values not the defaults.
    expect(service.describePolicy(CURRENT, 525).stacking[1].outcome).toContain('1/2 day');
  });
});
