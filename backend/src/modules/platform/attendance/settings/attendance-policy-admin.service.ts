import {
  BadRequestException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { AccessPolicyService } from '../../../../common/services/access-policy.service';
import { EventLoggerService } from '../../../../common/services/event-logger.service';
import { PolicyVersionService } from '../policy/policy-version.service';
import { policyCapabilities, type PolicyCapabilities } from './policy-capabilities';
import {
  previewChanges,
  resolveRequiredPresence,
  presenceDiverges,
  stackingExamples,
  validateLadder,
  validatePenalties,
  type PolicyChange,
} from './attendance-policy-settings';

/**
 * HR's authority over attendance policy.
 *
 * A THIN WRAPPER. PolicyVersionService already owns DRAFT -> APPROVED -> ACTIVE
 * -> SUPERSEDED, effective dating, series locking and historical resolution,
 * and none of that is reimplemented here. This class owns exactly four things
 * that are specific to attendance: who may act, which fields a client may
 * supply, whether the resulting policy is coherent, and what gets audited.
 *
 * AUTHORITY IS ENFORCED HERE, NOT ONLY ON THE ROUTE.
 *
 * A guard on a controller protects one path. The next internal caller, or the
 * next route somebody adds, protects nothing. Every mutation below asserts
 * authority before it does anything else, so a decorator is defence in depth
 * rather than the defence.
 */

// ─────────────────────────────────────────────────────────────────────────────
// What a client may supply
// ─────────────────────────────────────────────────────────────────────────────

/**
 * The ONLY fields a request may set.
 *
 * An allow-list, not a deny-list. Lifecycle state, provenance and identity are
 * absent by construction, so a payload cannot smuggle `status: 'ACTIVE'` or a
 * forged `approvedById` past this boundary however it is composed. Adding a
 * business field here is a deliberate act; forgetting to exclude a new internal
 * one is not possible.
 *
 * requiredPresenceMinutes is DELIBERATELY ABSENT. Two columns still hold that
 * value and neither has been made canonical, so it is read-only until the
 * restored-production audit says how often they disagree.
 */
export const POLICY_BUSINESS_FIELDS = [
  'name',
  'officialStart',
  'flexiArrivalUntil',
  'lateArrivalUntil',
  'halfDayArrivalUntil',
  'lateLoginPenaltyUnits',
  'halfDayArrivalPenaltyUnits',
  'fullDayPenaltyUnits',
  'presenceShortfallPenaltyUnits',
  'dailyMaximumPenaltyUnits',
  'permittedBreakMinutes',
  'lateExemptionEnabled',
  'geoFenceEnabled',
  'regularizationEnabled',
] as const;

export type PolicyBusinessField = (typeof POLICY_BUSINESS_FIELDS)[number];

/**
 * Values a request may never set, whatever it claims.
 *
 * Listed separately from the allow-list so a rejection can NAME what was
 * refused. Silently dropping `status` would let a caller believe a lifecycle
 * change had been requested and accepted.
 */
export const FORBIDDEN_INPUT_FIELDS = [
  'id',
  'status',
  'version',
  'policyKey',
  'createdById',
  'approvedById',
  'approvedAt',
  'supersededById',
  'effectiveTo',
  'isActive',
  'createdAt',
  'updatedAt',
  'sourceFingerprint',
  'automaticSettlementScope',
] as const;

export interface SanitiseResult {
  data: Record<string, any>;
  /** Fields the caller may not set: lifecycle, provenance, protected values. */
  refused: string[];
  /** Fields nothing recognises. Almost always a typo. */
  unknown: string[];
}

/**
 * FAIL CLOSED. Anything not on the business allow-list is an error.
 *
 * The tempting alternative is to drop unknown keys quietly, on the grounds
 * that a stale tab sending a field this build has not heard of is version skew
 * rather than an attack. That reasoning is fine for a preferences endpoint and
 * wrong for this one:
 *
 *     { lateArrvalUntil: '10:47' }
 *
 * A single transposed letter would return success, change nothing, and leave
 * HR believing the company's late cutoff had moved. On a settings API whose
 * values decide leave balances and salary impact, a caller being told to
 * refresh is a far smaller cost than a policy change that silently did not
 * happen.
 *
 * Unknown and forbidden are reported SEPARATELY because they need different
 * sentences: one is "check the spelling", the other is "you cannot set that".
 */
export function sanitisePolicyInput(input: Record<string, any> = {}): SanitiseResult {
  const data: Record<string, any> = {};
  const refused: string[] = [];
  const unknown: string[] = [];

  for (const [key, value] of Object.entries(input ?? {})) {
    if ((FORBIDDEN_INPUT_FIELDS as readonly string[]).includes(key)) {
      refused.push(key);
      continue;
    }
    if (!(POLICY_BUSINESS_FIELDS as readonly string[]).includes(key)) {
      unknown.push(key);
      continue;
    }
    data[key] = value;
  }

  return { data, refused, unknown };
}

/** Turns a rejection into a sentence somebody can act on. */
export function describeRejection(result: SanitiseResult): string[] {
  const messages: string[] = [];
  if (result.refused.length > 0) {
    messages.push(`These fields cannot be set directly: ${result.refused.join(', ')}.`);
  }
  if (result.unknown.length > 0) {
    messages.push(
      `Unrecognised field(s): ${result.unknown.join(', ')}. ` +
        'Check the spelling, or refresh the page if it is out of date.',
    );
  }
  return messages;
}

// ─────────────────────────────────────────────────────────────────────────────

export interface PolicyActorLike {
  id?: string;
  sub?: string;
  isHR?: boolean;
  role?: { name?: string } | string;
}

@Injectable()
export class AttendancePolicyAdminService {
  constructor(
    private readonly accessPolicy: AccessPolicyService,
    private readonly policyVersions: PolicyVersionService,
    private readonly eventLogger: EventLoggerService,
  ) {}

  /**
   * May this person change attendance policy at all?
   *
   * isHrOrAdmin is the canonical helper and is used rather than a literal role
   * list, so this cannot drift from the rest of the codebase.
   *
   * THE ATTENDANCE DATA OPERATOR CAPABILITY IS NOT CONSULTED, on purpose. It
   * grants authority to prepare and preview an import; letting it also decide
   * the company's late-arrival penalty would turn an operational convenience
   * into policy authority. A TEAM_LEAD carrying that flag and no HR authority
   * is refused here, which is the case this service was written around.
   */
  assertMayAdministerPolicy(actor: PolicyActorLike): void {
    if (!this.accessPolicy.isHrOrAdmin(actor as any)) {
      throw new ForbiddenException(
        'Attendance policy is managed by HR and administrators.',
      );
    }
  }

  private actorId(actor: PolicyActorLike): string {
    const id = actor?.id ?? actor?.sub;
    if (!id) throw new ForbiddenException('Not authorized');
    return id;
  }

  private roleName(actor: PolicyActorLike): string {
    const role = actor?.role;
    return typeof role === 'string' ? role : (role?.name ?? '');
  }

  // ── Validation ────────────────────────────────────────────────────────────

  /**
   * Validates the WHOLE resulting policy, never the patch alone.
   *
   * A change is only coherent against what it lands on. Moving the late cutoff
   * to 10:00 is fine in isolation and invalid against a flexi window that ends
   * at 10:30 -- validating the patch alone would accept it and leave a policy
   * whose late band classifies nobody.
   */
  assertCoherent(merged: Record<string, any>): void {
    const problems = [...validateLadder(merged), ...validatePenalties(merged)];
    if (problems.length > 0) {
      throw new BadRequestException(problems.map((p) => `${p.field}: ${p.message}`));
    }
  }

  // ── Lifecycle ─────────────────────────────────────────────────────────────

  /**
   * A new DRAFT derived from an existing version.
   *
   * Derived, never blank. PolicyVersionService.createNextVersion copies the
   * previous version forward, so a field HR did not touch keeps its value --
   * building a draft from only the submitted fields would silently blank
   * everything else.
   */
  async createDraft(
    actor: PolicyActorLike,
    input: { fromVersionId: string; effectiveFrom: string | Date; reason?: string } & Record<string, any>,
  ) {
    this.assertMayAdministerPolicy(actor);
    const { fromVersionId, effectiveFrom, reason, ...rest } = input ?? ({} as any);
    if (!fromVersionId) throw new BadRequestException('fromVersionId is required.');
    if (!effectiveFrom) throw new BadRequestException('effectiveFrom is required.');

    const sanitised = sanitisePolicyInput(rest);
    const problems = describeRejection(sanitised);
    if (problems.length > 0) throw new BadRequestException(problems);
    const data = sanitised.data;

    const previous = await this.policyVersions.resolveById('ATTENDANCE_POLICY', fromVersionId);
    this.assertCoherent({ ...(previous ?? {}), ...data });

    const created = await this.policyVersions.createNextVersion(
      'ATTENDANCE_POLICY',
      fromVersionId,
      data,
      { userId: this.actorId(actor), role: this.roleName(actor) },
      effectiveFrom,
    );

    this.audit(actor, 'ATTENDANCE_POLICY_DRAFT_CREATED', created?.id, {
      fromVersionId,
      effectiveFrom: String(effectiveFrom),
      reason: reason ?? null,
      fieldsChanged: Object.keys(data),
    });

    return created;
  }

  /** Edits a DRAFT. PolicyVersionService refuses anything else. */
  async updateDraft(actor: PolicyActorLike, id: string, patch: Record<string, any>) {
    this.assertMayAdministerPolicy(actor);

    const sanitised = sanitisePolicyInput(patch);
    const problems = describeRejection(sanitised);
    if (problems.length > 0) throw new BadRequestException(problems);
    const data = sanitised.data;

    const current = await this.policyVersions.resolveById('ATTENDANCE_POLICY', id);
    this.assertCoherent({ ...(current ?? {}), ...data });

    const updated = await this.policyVersions.updateDraft('ATTENDANCE_POLICY', id, data);

    this.audit(actor, 'ATTENDANCE_POLICY_DRAFT_UPDATED', id, {
      fieldsChanged: Object.keys(data),
    });

    return updated;
  }

  async approveDraft(actor: PolicyActorLike, id: string) {
    // PolicyVersionService.approve() checks the state transition and NOTHING
    // else: no role gate, and no rule against approving your own draft. So the
    // authority for approval has to be supplied here.
    //
    // AND THAT IS ALL IT IS. A creator MAY approve their own draft under the
    // current semantics. The two-person safeguard lives on activation, not
    // here, and describing this as maker-checker would claim a protection the
    // system does not provide.
    this.assertMayAdministerPolicy(actor);

    const approved = await this.policyVersions.approve('ATTENDANCE_POLICY', id, {
      userId: this.actorId(actor),
      role: this.roleName(actor),
    });

    this.audit(actor, 'ATTENDANCE_POLICY_APPROVED', id, {});
    return approved;
  }

  /**
   * Activation.
   *
   * NARROWER THAN THE REST, and not by this class's choosing:
   * PolicyVersionService restricts activation to ADMIN or SUPER_ADMIN and
   * refuses an actor who created the draft. HR may write and approve a policy;
   * turning it on takes a second person with administrative authority. That is
   * the existing maker-checker rule and it is passed through untouched.
   *
   * ACTIVATING A POLICY IS NOT A PROCESSING CUTOVER. The three attendance
   * processing flags are not touched here; a policy can be live and still be
   * evaluated by nothing until somebody deliberately switches evaluation on.
   */
  async activateDraft(actor: PolicyActorLike, id: string) {
    this.assertMayAdministerPolicy(actor);

    const activated = await this.policyVersions.activate('ATTENDANCE_POLICY', id, {
      userId: this.actorId(actor),
      role: this.roleName(actor),
    });

    this.audit(actor, 'ATTENDANCE_POLICY_ACTIVATED', id, {
      effectiveFrom: activated?.effectiveFrom ? String(activated.effectiveFrom) : null,
    });

    return activated;
  }

  // ── Reads ─────────────────────────────────────────────────────────────────

  /** What HR is about to approve, in words. */
  async preview(
    actor: PolicyActorLike,
    currentId: string,
    draftId: string,
  ): Promise<PolicyChange[]> {
    this.assertMayAdministerPolicy(actor);
    const [current, draft] = await Promise.all([
      this.policyVersions.resolveById('ATTENDANCE_POLICY', currentId),
      this.policyVersions.resolveById('ATTENDANCE_POLICY', draftId),
    ]);
    return previewChanges(current ?? {}, draft ?? {});
  }

  /**
   * The resolved policy as a control plane reads it.
   *
   * Required presence arrives as ONE number with its source, and no setter.
   */
  describePolicy(
    policy: Record<string, any> | null,
    shiftMinutes: number | null | undefined,
  ) {
    const presence = resolveRequiredPresence(shiftMinutes, policy?.minimumWorkingMinutes);
    return {
      policy,
      resolvedRequiredPresenceMinutes: presence.minutes,
      requiredPresenceSource: presence.source,
      requiredPresenceReadOnly: presence.readOnly,
      requiredPresenceNote: presence.note,
      requiredPresenceDiverges: presenceDiverges(shiftMinutes, policy?.minimumWorkingMinutes),
      stacking: policy ? stackingExamples(policy as any) : [],
    };
  }

  /**
   * What this actor may do to this version, answered by the server.
   *
   * The frontend would otherwise rebuild the rule as
   * `role === 'ADMIN' && createdById !== me`, which is a second copy of an
   * authority rule that already exists -- and the copy nobody tests against the
   * real lifecycle is the one that ends up offering a button the server
   * refuses.
   */
  capabilitiesFor(actor: PolicyActorLike, version: any): PolicyCapabilities {
    return policyCapabilities(
      {
        id: actor?.id ?? actor?.sub ?? '',
        isHrOrAdmin: this.accessPolicy.isHrOrAdmin(actor as any),
        isAdmin: this.accessPolicy.isAdmin(actor as any),
      },
      version,
    );
  }

  private audit(
    actor: PolicyActorLike,
    action: string,
    entityId: string | undefined,
    metadata: Record<string, any>,
  ) {
    this.eventLogger
      .log({
        actorId: this.actorId(actor),
        entityType: 'AttendancePolicy',
        entityId: entityId ?? '(unknown)',
        action,
        metadata,
      })
      .catch(() => {});
  }
}
