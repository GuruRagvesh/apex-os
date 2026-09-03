import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../../../prisma/prisma.service';
import { AccessPolicyService } from '../../../../common/services/access-policy.service';
import { EventLoggerService } from '../../../../common/services/event-logger.service';
import { SettingsService } from '../../settings/settings.service';
import { PolicyVersionService } from '../policy/policy-version.service';
import { RECIPIENT_SETTING_KEY } from '../reports/payroll-report.service';
import {
  ATTENDANCE_V2_DEFAULTS,
  ATTENDANCE_V2_SETTING_KEY,
} from '../punch/punch-evidence.types';
import {
  POLICY_FIELD_CLASSES,
  SHIFT_FIELD_CLASSES,
  SYSTEM_INVARIANTS,
  type ClassifiedField,
} from './attendance-settings.types';

/**
 * Attendance Settings — the control plane.
 *
 * WHO OWNS WHAT
 *
 * HR owns configuration. An attendance data operator prepares imports and
 * receives the Finance handoff, and neither of those is a reason to let them
 * change the rules. The operator flag is checked NOWHERE in this file for
 * authorisation: it grants preparation, and preparation only.
 *
 * WHY THIS SCREEN CANNOT MAKE ANYBODY HR
 *
 * A settings page that can grant the authority required to use it is a
 * privilege-escalation path wearing a form. Nothing here writes `isHR` or
 * `roleId`; those live with People/Administration, and this module only reads
 * them to show who already holds authority.
 *
 * The one capability it does grant is `isAttendanceDataOperator`, which is
 * strictly narrower than the authority needed to grant it -- an operator can
 * never approve or apply their own work, so handing it out cannot escalate the
 * granter or the grantee.
 */

/** Audit actions. `OperationalEvent.action` is a String column; no migration. */
export const SETTINGS_ACTIONS = {
  OPERATOR_GRANTED: 'ATTENDANCE_DATA_OPERATOR_GRANTED',
  OPERATOR_REVOKED: 'ATTENDANCE_DATA_OPERATOR_REVOKED',
} as const;

export interface DataOperator {
  id: string;
  name: string;
  email: string;
  employeeId: string | null;
  role: string;
  /** Shown so HR can see that granting this did not make anybody HR. */
  isHR: boolean;
}

@Injectable()
export class AttendanceSettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accessPolicy: AccessPolicyService,
    private readonly eventLogger: EventLoggerService,
    private readonly settings: SettingsService,
    private readonly policyVersions: PolicyVersionService,
  ) {}

  private actorId(actor: any): string {
    const id = actor?.id ?? actor?.sub;
    if (!id) throw new ForbiddenException('Not authenticated');
    return id;
  }

  /**
   * The single authority gate for every settings route.
   *
   * Deliberately does NOT consult isAttendanceDataOperator. Komal-shaped
   * actors -- a team lead who is also a data operator -- reach the importer and
   * stop there. If that flag ever appeared in this check, the operator role
   * would silently become an administrative one.
   */
  assertMayAdminister(actor: any) {
    if (!this.accessPolicy.isHrOrAdmin(actor)) {
      throw new ForbiddenException(
        'Attendance settings are managed by HR and administrators.',
      );
    }
  }

  // ── Data operators ────────────────────────────────────────────────────────

  async listDataOperators(actor: any): Promise<DataOperator[]> {
    this.assertMayAdminister(actor);
    const rows = await this.prisma.user.findMany({
      where: { isAttendanceDataOperator: true },
      select: {
        id: true, name: true, email: true, employeeId: true, isHR: true,
        role: { select: { name: true } },
      },
      orderBy: { name: 'asc' },
    });
    return rows.map((u) => ({
      id: u.id,
      name: u.name,
      email: u.email,
      employeeId: u.employeeId,
      role: u.role?.name ?? '',
      isHR: Boolean(u.isHR),
    }));
  }

  /**
   * Grants or revokes the operator capability, and NOTHING else.
   *
   * The update names exactly one column. Spreading a caller-supplied object
   * here would make this endpoint a general-purpose user editor reachable from
   * a settings screen, which is how a narrow capability grant becomes a way to
   * set isHR.
   */
  private async setOperator(actor: any, userId: string, grant: boolean) {
    this.assertMayAdminister(actor);
    const actorId = this.actorId(actor);

    const before = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true, name: true, email: true, isActive: true,
        isAttendanceDataOperator: true, isHR: true, roleId: true,
      },
    });
    if (!before) throw new NotFoundException('User not found');
    if (grant && !before.isActive) {
      throw new BadRequestException(
        'That account is inactive. Reactivate it before granting a capability to it.',
      );
    }

    // Idempotent, and says so rather than writing an audit entry that records
    // no change.
    if (before.isAttendanceDataOperator === grant) {
      return { changed: false, operators: await this.listDataOperators(actor) };
    }

    const after = await this.prisma.user.update({
      where: { id: userId },
      data: { isAttendanceDataOperator: grant },
      select: {
        id: true, isAttendanceDataOperator: true, isHR: true, roleId: true,
      },
    });

    // Belt and braces. The update above names one column, but this is a
    // capability grant on a live payroll-adjacent system, and an assertion
    // costs nothing next to the cost of being wrong.
    if (after.isHR !== before.isHR || after.roleId !== before.roleId) {
      throw new Error(
        'Refusing to continue: granting the operator capability altered role or HR authority.',
      );
    }

    await this.eventLogger
      .log({
        actorId,
        entityType: 'User',
        entityId: userId,
        action: grant ? SETTINGS_ACTIONS.OPERATOR_GRANTED : SETTINGS_ACTIONS.OPERATOR_REVOKED,
        fromState: String(before.isAttendanceDataOperator),
        toState: String(grant),
        metadata: {
          subject: { id: before.id, name: before.name, email: before.email },
          // Recorded explicitly so an auditor can see these did not move.
          roleIdUnchanged: before.roleId === after.roleId,
          isHrUnchanged: before.isHR === after.isHR,
        },
      })
      .catch(() => {});

    return { changed: true, operators: await this.listDataOperators(actor) };
  }

  addDataOperator(actor: any, userId: string) {
    return this.setOperator(actor, userId, true);
  }

  removeDataOperator(actor: any, userId: string) {
    return this.setOperator(actor, userId, false);
  }

  /**
   * Who currently holds attendance authority, and how they came by it.
   *
   * Read-only by design: this page shows authority, it does not confer it.
   * HR status and roles are changed in People/Administration.
   */
  async authoritySummary(actor: any) {
    this.assertMayAdminister(actor);

    const [administrators, operators] = await Promise.all([
      this.prisma.user.findMany({
        where: {
          isActive: true,
          OR: [{ isHR: true }, { role: { name: { in: ['ADMIN', 'SUPER_ADMIN'] } } }],
        },
        select: {
          id: true, name: true, email: true, isHR: true,
          role: { select: { name: true } },
        },
        orderBy: { name: 'asc' },
      }),
      this.listDataOperators(actor),
    ]);

    return {
      administrators: administrators.map((u) => ({
        id: u.id,
        name: u.name,
        email: u.email,
        role: u.role?.name ?? '',
        isHR: Boolean(u.isHR),
        grantedHere: false,
      })),
      operators,
      // Stated rather than implied, because it is the property that keeps this
      // screen from being an escalation path.
      note:
        'HR authority and roles are managed in People / Administration. ' +
        'Attendance settings can grant the data operator capability only.',
    };
  }

  // ── The settings snapshot ─────────────────────────────────────────────────

  /**
   * One curated read for the whole settings landing page.
   *
   * ONE ENDPOINT, DELIBERATELY. The alternative is a frontend that assembles
   * this page from eight internal domain APIs, which makes the screen depend on
   * the backend's module boundaries -- so every refactor behind those
   * boundaries becomes a frontend change.
   *
   * Every value here is READ from its existing owner. No second source of truth
   * is created: the policy comes from PolicyVersionService, the Finance
   * recipients from the same AppSetting key the payroll module writes, the
   * processing flags from the same key the processing service reads. This
   * method is a view, and writes go to the owners.
   */
  async overview(actor: any) {
    this.assertMayAdminister(actor);

    const today = new Date().toISOString().slice(0, 10);

    const [activePolicy, policyHistory, operators, financeValue, processingCfg, weeklyOff] =
      await Promise.all([
        this.policyVersions.resolvePolicyOn('ATTENDANCE_POLICY', today).catch(() => null),
        this.policyVersions.listVersions('ATTENDANCE_POLICY').catch(() => []),
        this.listDataOperators(actor),
        this.settings.get(RECIPIENT_SETTING_KEY).catch(() => null),
        this.settings.get(ATTENDANCE_V2_SETTING_KEY).catch(() => null),
        this.prisma.weeklyOffPolicy.findFirst({
          where: { isActive: true },
          orderBy: { effectiveFrom: 'desc' },
        }).catch(() => null),
      ]);

    const shift = activePolicy
      ? await this.policyVersions
          .resolvePolicyOn('SHIFT_POLICY', today, { attendancePolicyId: activePolicy.id })
          .catch(() => null)
      : null;

    const flag = (key: keyof typeof ATTENDANCE_V2_DEFAULTS) =>
      ((processingCfg as any)?.[key] ?? ATTENDANCE_V2_DEFAULTS[key]) === true;

    return {
      policy: {
        active: activePolicy ? this.describePolicy(activePolicy, POLICY_FIELD_CLASSES) : null,
        shift: shift ? this.describePolicy(shift, SHIFT_FIELD_CLASSES) : null,
        // A version whose effective date has not arrived yet. HR needs to see
        // this: it is the change that will alter interpretation, and the date
        // it starts mattering.
        scheduled: this.scheduledVersions(policyHistory, today),
        history: (policyHistory as any[]).map((v) => this.versionSummary(v)),
      },
      calendar: {
        weeklyOff: weeklyOff
          ? {
              name: weeklyOff.name,
              everySunday: weeklyOff.everySunday,
              secondSaturday: weeklyOff.secondSaturday,
              fourthSaturday: weeklyOff.fourthSaturday,
              effectiveFrom: weeklyOff.effectiveFrom,
              // Named honestly. This is the one calendar model with no version
              // series, so changing it reinterprets past dates.
              versioned: false,
              warning:
                'Weekly offs are not yet effective-dated. Changing them would alter how ' +
                'past dates are interpreted, so they are read-only here until versioned.',
            }
          : null,
      },
      dataOperators: operators,
      finance: {
        // Read through the payroll module's own setting key. Edits go to
        // POST /attendance/payroll/recipient, which stays the only writer.
        recipients: this.describeRecipients(financeValue),
        managedAt: '/attendance/payroll/recipient',
      },
      protectedState: {
        automaticEvaluationEnabled: flag('automaticEvaluationEnabled' as any),
        shadowEnabled: flag('shadowEnabled' as any),
        officialWriteEnabled: flag('officialWriteEnabled' as any),
        note:
          'Processing mode is a deployment decision, not an HR setting. It is shown here ' +
          'so its state is visible, and it is not editable from this screen.',
      },
      invariants: SYSTEM_INVARIANTS,
      capabilities: {
        // What THIS actor may do, so the frontend need not re-derive it.
        mayAdministerSettings: true,
        mayManageDataOperators: true,
        mayManageFinanceRecipients: true,
        // Stated explicitly because it is the thing this screen must never do.
        mayGrantHrAuthority: false,
        mayEditPolicyInPlace: false,
      },
    };
  }

  /** A policy row as classified fields. Unclassified columns are not exposed. */
  private describePolicy(
    row: Record<string, any>,
    classes: Record<string, { class: string; label: string; note?: string; unit?: any }>,
  ) {
    const fields: ClassifiedField[] = Object.entries(classes).map(([key, meta]) => ({
      key,
      label: meta.label,
      value: row[key] ?? null,
      class: meta.class as ClassifiedField['class'],
      note: meta.note,
      unit: meta.unit,
    }));

    return { ...this.versionSummary(row), fields };
  }

  private versionSummary(row: Record<string, any>) {
    return {
      id: row.id,
      name: row.name,
      policyKey: row.policyKey,
      version: row.version,
      status: row.status,
      effectiveFrom: row.effectiveFrom,
      effectiveTo: row.effectiveTo ?? null,
      createdById: row.createdById ?? null,
      approvedById: row.approvedById ?? null,
      approvedAt: row.approvedAt ?? null,
    };
  }

  /**
   * Versions that will start governing attendance later.
   *
   * Surfaced separately from history because they are the only entries that
   * change the future. A settings page that showed only what is active today
   * would hide a change somebody already approved.
   */
  private scheduledVersions(versions: any[], today: string) {
    return (versions ?? [])
      .filter(
        (v) =>
          (v.status === 'APPROVED' || v.status === 'DRAFT') &&
          v.effectiveFrom &&
          new Date(v.effectiveFrom).toISOString().slice(0, 10) > today,
      )
      .map((v) => this.versionSummary(v));
  }

  /** Tolerates the legacy flat-string shape, exactly as the payroll module does. */
  private describeRecipients(value: unknown) {
    if (!value) return null;
    const to = typeof value === 'string' ? value : ((value as any)?.to ?? (value as any)?.email ?? null);
    const cc = Array.isArray((value as any)?.cc) ? (value as any).cc : [];
    return to ? { to, cc } : null;
  }

}
