/**
 * What this person may do to this policy version, decided by the server.
 *
 * WHY THIS EXISTS RATHER THAN LIVING IN REACT
 *
 * The obvious frontend shortcut is:
 *
 *     role === 'ADMIN' && version.createdById !== me.id
 *
 * which is a second copy of a rule that already lives in PolicyVersionService.
 * Two copies of an authority rule diverge -- not immediately, but the first
 * time somebody changes one of them. And the copy in React is the one nobody
 * tests against the real lifecycle, so the screen ends up confidently offering
 * a button the server will refuse, or hiding one it would have allowed.
 *
 * So the server answers the question and the client renders the answer.
 *
 * PRESENTATION METADATA, NOT ENFORCEMENT. Every value here is also enforced by
 * AttendancePolicyAdminService and by PolicyVersionService. A client that
 * ignored all of it entirely would gain nothing: it would simply meet the same
 * refusals as an HTTP error instead of a hidden button.
 *
 * Pure: no Prisma, no Nest.
 */

export type PolicyLifecycleStatus = 'DRAFT' | 'APPROVED' | 'ACTIVE' | 'SUPERSEDED';

export type ActivationBlockedReason =
  /** Not HR and not an administrator: no policy authority at all. */
  | 'NOT_AUTHORIZED'
  /** HR may write and approve a policy; only an administrator switches it on. */
  | 'REQUIRES_ADMINISTRATOR'
  /** The two-person safeguard: whoever wrote it is not who turns it on. */
  | 'CREATOR_CANNOT_ACTIVATE'
  /** Nothing to activate yet. */
  | 'NOT_APPROVED'
  | 'ALREADY_ACTIVE'
  | 'SUPERSEDED';

export interface PolicyCapabilities {
  canEdit: boolean;
  canApprove: boolean;
  canActivate: boolean;
  /** Present whenever canActivate is false, so a screen can explain itself. */
  activationBlockedReason: ActivationBlockedReason | null;
  /** A sentence HR can read. Never a status code or a class name. */
  activationMessage: string | null;
}

export interface CapabilityActor {
  id: string;
  isHrOrAdmin: boolean;
  isAdmin: boolean;
}

export interface CapabilityVersion {
  status: PolicyLifecycleStatus | string;
  createdById?: string | null;
}

export const ACTIVATION_MESSAGE: Record<ActivationBlockedReason, string> = {
  NOT_AUTHORIZED: 'Attendance policy is managed by HR and administrators.',
  REQUIRES_ADMINISTRATOR: 'Approved — awaiting activation by an administrator.',
  CREATOR_CANNOT_ACTIVATE:
    'Approved — requires activation by another authorised administrator.',
  NOT_APPROVED: 'This version must be approved before it can be activated.',
  ALREADY_ACTIVE: 'This version is already in effect.',
  SUPERSEDED: 'This version has been superseded.',
};

/**
 * The capability model for one actor against one version.
 *
 * ORDER MATTERS in the activation checks, because the FIRST true reason is the
 * one shown. Authority is asked before lifecycle: telling somebody a draft is
 * unapproved, when the real answer is that they could never activate anything,
 * sends them to chase an approval that will not help them.
 *
 * REQUIRES_ADMINISTRATOR is deliberately phrased as a state of the policy
 * rather than a deficiency of the reader: HR sees "awaiting activation by an
 * administrator", which is true and actionable, rather than "you are not
 * permitted", which reads as a fault.
 */
export function policyCapabilities(
  actor: CapabilityActor | null | undefined,
  version: CapabilityVersion | null | undefined,
): PolicyCapabilities {
  const none: PolicyCapabilities = {
    canEdit: false,
    canApprove: false,
    canActivate: false,
    activationBlockedReason: 'NOT_AUTHORIZED',
    activationMessage: ACTIVATION_MESSAGE.NOT_AUTHORIZED,
  };

  if (!actor || !actor.isHrOrAdmin) return none;
  if (!version) return { ...none, activationBlockedReason: 'NOT_APPROVED',
    activationMessage: ACTIVATION_MESSAGE.NOT_APPROVED };

  const status = String(version.status);
  const isDraft = status === 'DRAFT';
  const isApproved = status === 'APPROVED';

  const blocked = (reason: ActivationBlockedReason): PolicyCapabilities => ({
    canEdit: isDraft,
    canApprove: isDraft,
    canActivate: false,
    activationBlockedReason: reason,
    activationMessage: ACTIVATION_MESSAGE[reason],
  });

  if (status === 'ACTIVE') return blocked('ALREADY_ACTIVE');
  if (status === 'SUPERSEDED') return blocked('SUPERSEDED');
  if (!isApproved) return blocked('NOT_APPROVED');

  // Approved. Authority before pairing, so the first answer is the useful one.
  if (!actor.isAdmin) return blocked('REQUIRES_ADMINISTRATOR');
  if (version.createdById && version.createdById === actor.id) {
    return blocked('CREATOR_CANNOT_ACTIVATE');
  }

  return {
    canEdit: false,
    canApprove: false,
    canActivate: true,
    activationBlockedReason: null,
    activationMessage: null,
  };
}
