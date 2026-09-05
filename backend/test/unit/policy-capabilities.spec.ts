import {
  ACTIVATION_MESSAGE,
  policyCapabilities,
  type CapabilityActor,
} from '../../src/modules/platform/attendance/settings/policy-capabilities';

/**
 * What the server tells a screen it may offer.
 *
 * The rule being modelled is easy to state and easy to get subtly wrong:
 * HR may write and approve a policy but never activate one, an administrator
 * may activate one they did not write, and nobody activates their own.
 *
 * These tests exist because the alternative is React re-deriving that from
 * `role === 'ADMIN' && createdById !== me` -- a second copy of an authority
 * rule, and the copy nobody tests against the real lifecycle.
 */

const hr: CapabilityActor = { id: 'u-hr', isHrOrAdmin: true, isAdmin: false };
const admin: CapabilityActor = { id: 'u-admin', isHrOrAdmin: true, isAdmin: true };
const outsider: CapabilityActor = { id: 'u-komal', isHrOrAdmin: false, isAdmin: false };

const version = (status: string, createdById: string | null = 'u-someone-else') =>
  ({ status, createdById });

// ════════════════════════════════════════════════════════════════════════════
describe('nobody without policy authority is offered anything', () => {
  it('1. the Komal-shaped user gets no capability at all', () => {
    const c = policyCapabilities(outsider, version('DRAFT'));
    expect(c).toMatchObject({ canEdit: false, canApprove: false, canActivate: false });
    expect(c.activationBlockedReason).toBe('NOT_AUTHORIZED');
  });

  it('2. and neither does an absent actor', () => {
    expect(policyCapabilities(null, version('APPROVED')).canActivate).toBe(false);
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('HR writes and approves; HR does not activate', () => {
  it('3. a draft may be edited and approved', () => {
    const c = policyCapabilities(hr, version('DRAFT'));
    expect(c.canEdit).toBe(true);
    expect(c.canApprove).toBe(true);
    expect(c.canActivate).toBe(false);
  });

  it('4. AN APPROVED POLICY READS AS AWAITING AN ADMINISTRATOR', () => {
    // Phrased as a state of the policy, not a deficiency of the reader.
    // "You are not permitted" reads as a fault; this is simply what happens
    // next.
    const c = policyCapabilities(hr, version('APPROVED'));
    expect(c.canActivate).toBe(false);
    expect(c.activationBlockedReason).toBe('REQUIRES_ADMINISTRATOR');
    expect(c.activationMessage).toMatch(/awaiting activation by an administrator/i);
    expect(c.activationMessage).not.toMatch(/not permitted|denied|forbidden/i);
  });

  it('5. HR APPROVING THEIR OWN DRAFT IS ALLOWED', () => {
    // The safeguard is on ACTIVATION, not approval. Claiming otherwise would
    // promise a two-person approval this system does not implement.
    const c = policyCapabilities(hr, version('DRAFT', 'u-hr'));
    expect(c.canApprove).toBe(true);
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('administrators activate what they did not write', () => {
  it('6. an approved version by somebody else may be activated', () => {
    const c = policyCapabilities(admin, version('APPROVED', 'u-hr'));
    expect(c.canActivate).toBe(true);
    expect(c.activationBlockedReason).toBeNull();
    expect(c.activationMessage).toBeNull();
  });

  it('7. THE CREATOR CANNOT ACTIVATE THEIR OWN, EVEN AS AN ADMINISTRATOR', () => {
    const c = policyCapabilities(admin, version('APPROVED', 'u-admin'));
    expect(c.canActivate).toBe(false);
    expect(c.activationBlockedReason).toBe('CREATOR_CANNOT_ACTIVATE');
    expect(c.activationMessage).toMatch(/another authorised administrator/i);
  });

  it('8. an unrecorded creator does not block activation', () => {
    // PolicyVersionService behaves the same way: the pairing rule cannot be
    // satisfied by accident when nobody was recorded.
    expect(policyCapabilities(admin, version('APPROVED', null)).canActivate).toBe(true);
  });

  it('9. an unapproved draft cannot be activated by anyone', () => {
    const c = policyCapabilities(admin, version('DRAFT', 'u-hr'));
    expect(c.canActivate).toBe(false);
    expect(c.activationBlockedReason).toBe('NOT_APPROVED');
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('settled versions are read-only', () => {
  it('10. an active version is not editable, approvable or activatable', () => {
    const c = policyCapabilities(admin, version('ACTIVE'));
    expect(c).toMatchObject({ canEdit: false, canApprove: false, canActivate: false });
    expect(c.activationBlockedReason).toBe('ALREADY_ACTIVE');
  });

  it('11. nor is a superseded one', () => {
    const c = policyCapabilities(admin, version('SUPERSEDED'));
    expect(c.canEdit).toBe(false);
    expect(c.activationBlockedReason).toBe('SUPERSEDED');
  });

  it('12. ONLY A DRAFT IS EVER EDITABLE', () => {
    for (const status of ['APPROVED', 'ACTIVE', 'SUPERSEDED']) {
      expect(policyCapabilities(admin, version(status)).canEdit).toBe(false);
    }
    expect(policyCapabilities(admin, version('DRAFT')).canEdit).toBe(true);
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('the reason is the useful one', () => {
  it('13. AUTHORITY IS ANSWERED BEFORE LIFECYCLE', () => {
    // Telling somebody a draft is unapproved, when the real answer is that they
    // could never activate anything, sends them to chase an approval that will
    // not help them.
    const c = policyCapabilities(outsider, version('DRAFT'));
    expect(c.activationBlockedReason).toBe('NOT_AUTHORIZED');
    expect(c.activationBlockedReason).not.toBe('NOT_APPROVED');
  });

  it('14. every reason carries a sentence, and no sentence is a code', () => {
    for (const [reason, message] of Object.entries(ACTIVATION_MESSAGE)) {
      expect(message.length).toBeGreaterThan(15);
      expect(message).not.toContain(reason);
      expect(message).not.toMatch(/[A-Z]{2,}_[A-Z]{2,}/);
      expect(message).not.toMatch(/Error|Exception|409|403/);
    }
  });

  it('15. a blocked activation always explains itself', () => {
    const cases = [
      [outsider, 'DRAFT'], [hr, 'APPROVED'], [admin, 'DRAFT'],
      [admin, 'ACTIVE'], [admin, 'SUPERSEDED'],
    ] as const;
    for (const [actor, status] of cases) {
      const c = policyCapabilities(actor, version(status, 'u-admin'));
      expect(c.canActivate).toBe(false);
      expect(c.activationBlockedReason).not.toBeNull();
      expect(c.activationMessage).not.toBeNull();
    }
  });

  it('16. and an ALLOWED activation carries no explanation to display', () => {
    const c = policyCapabilities(admin, version('APPROVED', 'u-hr'));
    expect(c.activationMessage).toBeNull();
  });
});
