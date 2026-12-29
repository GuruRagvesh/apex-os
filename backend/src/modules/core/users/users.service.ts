import { Injectable, NotFoundException, ConflictException, ForbiddenException, BadRequestException, Optional } from '@nestjs/common';
import { DepartmentMembershipSyncService } from '../hierarchy/department-membership-sync.service';
import { Workbook } from 'exceljs';
import { PrismaService } from '../../../prisma/prisma.service';
import { AccessPolicyService } from '../../../common/services/access-policy.service';
import { EventLoggerService, OperationalAction } from '../../../common/services/event-logger.service';
import { EmailService } from '../../platform/email/email.service';
import { BackupVaultService } from '../../platform/backup-vault/backup-vault.service';
import { AttendanceCategory, PolicyStatus, Prisma } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { randomBytes, randomUUID } from 'crypto';
import { sanitizeChannels } from '../../operations/notifications/notification-channels';
import { VIEW_SCOPE_PREF, isAdminRole, viewDepartmentOf, viewDepartmentPeopleWhere } from '../../../common/services/view-scope';
import { RemediationException, buildRemediation } from '../../../common/remediation';
import { SetupIssueCode, UserSetupIssuesService } from './user-setup-issues.service';
import {
  GOVERNING_POLICY_STATUSES,
  POLICY_BASELINE_DATE,
  resolveContinuousPolicy,
} from '../../platform/attendance/policy/policy-continuity';
import { closeProfilesAt, reopenProfileFrom } from '../../platform/attendance/timeline/profile-continuity';
import { deactivateUser } from './employment-continuity';
import { TransitionCapabilitiesService } from './transitions/capabilities.service';
import { EventsGateway } from '../../platform/gateway/events.gateway';
import { COMPANY_ID_PATTERN, normaliseCompanyId } from './employee-id.service';

// documentType value the Documents & Verification UI sends for a profile photo.
// Only this document type is allowed to update the user's avatar/photo.
const PROFILE_PHOTO_DOCUMENT_TYPE = 'PROFILE_PHOTO';
const EMPLOYMENT_BASELINE = '2020-12-01';
function isProfilePhotoType(documentType?: string): boolean {
  return (documentType ?? '').toUpperCase().replace(/[\s-]+/g, '_') === PROFILE_PHOTO_DOCUMENT_TYPE;
}

@Injectable()
export class UsersService {
  constructor(
    private prisma: PrismaService,
    private accessPolicy: AccessPolicyService,
    private eventLogger: EventLoggerService,
    private emailService: EmailService,
    private backupVaultService: BackupVaultService,
    @Optional() private setupIssues?: UserSetupIssuesService,
    @Optional() private capabilities?: TransitionCapabilitiesService,
    @Optional() private gateway?: EventsGateway,
    @Optional() private membershipSync?: DepartmentMembershipSyncService,
  ) {}

  /**
   * Aligns the organisation projection (primary department membership and primary role assignment) with User.departmentId inside
   * the CALLER'S transaction. Every writer of User.departmentId calls this in the same unit of work, so a failed alignment rolls
   * the department change back. Writes and audits nothing when the projection already matches.
   */
  private syncDepartment(tx: Prisma.TransactionClient, userId: string, actorId: string, operation: string, reason: string) {
    if (!this.membershipSync) this.membershipSync = new DepartmentMembershipSyncService();
    return this.membershipSync.sync(tx, userId, { actorId, operation, reason });
  }

  /**
   * Setup health for one person (Phase 1, read-only). Admin, Super Admin and HR
   * authority (isHR) only. Empty until Phase 2 detection writes issues.
   */
  async listSetupIssues(userId: string, actor: any) {
    if (!this.accessPolicy.isHrOrAdmin(actor)) throw new ForbiddenException('Only Admin, Super Admin or HR can view setup health.');
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { id: true } });
    if (!user) throw new NotFoundException('User not found');
    const issues = await this.prisma.userSetupIssue.findMany({
      where: { userId },
      orderBy: [{ status: 'asc' }, { firstDetectedAt: 'asc' }],
      select: { id: true, code: true, domain: true, severity: true, remediationClass: true, status: true, firstDetectedAt: true, lastDetectedAt: true, acknowledgedAt: true, resolvedAt: true },
    });
    return { userId, issues };
  }

  /** The Deleted account principal is never edited, reset, reactivated or deactivated. */
  private async assertNotSystemAccount(id: string) {
    const row = await this.prisma.user.findUnique({ where: { id }, select: { isSystemAccount: true } });
    if (row?.isSystemAccount) throw new ForbiddenException('This is a system account and cannot be changed.');
  }

  private joiningDate(value: string | Date | undefined): Date {
    if (!value) {
      throw new BadRequestException('Joining date is required for attendance onboarding');
    }
    if (value instanceof Date) {
      if (Number.isNaN(value.getTime())) {
        throw new BadRequestException('Joining date must be a valid date');
      }
      const normalized = new Date(`${value.toISOString().slice(0, 10)}T00:00:00.000Z`);
      this.assertEmploymentBaseline(normalized);
      return normalized;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      throw new BadRequestException('Joining date must be a valid date');
    }
    const raw = new Date(`${value}T00:00:00.000Z`);
    if (Number.isNaN(raw.getTime()) || raw.toISOString().slice(0, 10) !== value) {
      throw new BadRequestException('Joining date must be a valid date');
    }
    this.assertEmploymentBaseline(raw);
    return raw;
  }

  private assertEmploymentBaseline(value: Date) {
    if (value.toISOString().slice(0, 10) < EMPLOYMENT_BASELINE) {
      throw new BadRequestException(`Joining date cannot be before ${EMPLOYMENT_BASELINE}.`);
    }
  }

  private normalizedEmail(value: unknown): string {
    const email = typeof value === 'string' ? value.trim().toLowerCase() : '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new BadRequestException('Enter a valid email address.');
    }
    return email;
  }

  private assertPassword(value: unknown) {
    if (typeof value !== 'string' || value.length < 8 || value.length > 128 || value.trim().length === 0) {
      throw new BadRequestException('Password must be between 8 and 128 characters and cannot be blank.');
    }
  }

  private personName(value: unknown): string {
    const name = typeof value === 'string' ? value.trim() : '';
    if (!name || name.length > 200) throw new BadRequestException('Enter the person\'s name (up to 200 characters).');
    return name;
  }

  /**
   * What an email address already belongs to (Phase 2, B2). Decided inside the
   * caller's transaction under a lock on the normalized address, so two
   * submissions for one address cannot both pass the check.
   *
   *   active or scheduled to join  -> EMAIL_BELONGS_TO_ACTIVE_USER (view them)
   *   deactivated                  -> EMAIL_BELONGS_TO_DEACTIVATED_USER (Reactivate)
   *   archived                     -> EMAIL_BELONGS_TO_ARCHIVED_USER (Rehire)
   *   system account               -> EMAIL_RESERVED_FOR_SYSTEM_ACCOUNT (refused)
   *   permanently deleted          -> no row holds it: a fresh account is fine
   */
  private async assertEmailAvailable(tx: Prisma.TransactionClient, email: string, exceptUserId?: string) {
    await tx.$queryRaw`SELECT 1 AS "locked" FROM (SELECT pg_advisory_xact_lock(hashtextextended(${`user-email:${email}`}, 0))) AS l`;
    const existing = await tx.user.findFirst({
      where: { email: { equals: email, mode: 'insensitive' }, ...(exceptUserId ? { id: { not: exceptUserId } } : {}) },
      select: { id: true, name: true, isActive: true, isSystemAccount: true, employmentState: true, scheduledActivationOn: true },
    });
    if (!existing) return;
    if (existing.isSystemAccount) {
      throw new ConflictException({ message: 'This email belongs to a system account and cannot be used.', code: 'EMAIL_RESERVED_FOR_SYSTEM_ACCOUNT' });
    }
    if (existing.isActive || existing.employmentState === 'SCHEDULED_TO_JOIN') {
      throw new ConflictException({
        message: existing.isActive
          ? `${existing.name} already uses this email.`
          : `${existing.name} already uses this email and is scheduled to join.`,
        code: 'EMAIL_BELONGS_TO_ACTIVE_USER',
        existingUser: {
          id: existing.id,
          name: existing.name,
          scheduledActivationOn: existing.scheduledActivationOn?.toISOString().slice(0, 10) ?? null,
        },
      });
    }
    // Same-account return paths keep the person's history with them; a second
    // account for one person is never created.
    const archivedAt = await this.archivedAt(existing.id);
    if (archivedAt) {
      throw new ConflictException({
        message: `${existing.name} is archived with this email. Rehire them to bring the same account back.`,
        code: 'EMAIL_BELONGS_TO_ARCHIVED_USER',
        inactiveUser: { id: existing.id, name: existing.name, archivedAt: archivedAt.toISOString() },
      });
    }
    throw new ConflictException({
      message: `${existing.name} is deactivated with this email. Reactivate them instead of creating a second account.`,
      code: 'EMAIL_BELONGS_TO_DEACTIVATED_USER',
      inactiveUser: { id: existing.id, name: existing.name, archivedAt: null },
    });
  }

  /**
   * Role and department are checked again at commit (B1/B8): either may have
   * been removed after the form loaded. The department is optional.
   */
  private async assertRoleAndDepartment(tx: Prisma.TransactionClient, roleId: unknown, departmentId: string | null) {
    const role = typeof roleId === 'string' && roleId ? await tx.role.findUnique({ where: { id: roleId }, select: { id: true } }) : null;
    if (!role) throw new RemediationException(buildRemediation('ROLE_NOT_FOUND_OR_REMOVED', { details: { field: 'roleId' } }));
    if (departmentId) {
      const department = await tx.department.findUnique({ where: { id: departmentId }, select: { id: true } });
      if (!department) throw new RemediationException(buildRemediation('DEPARTMENT_NOT_FOUND_OR_REMOVED', { details: { field: 'departmentId' } }));
    }
  }

  /** A role or department deleted between the check and the write breaks the foreign key. */
  private async translateCommitError(error: any, roleId: unknown, departmentId: string | null): Promise<never> {
    if (error?.code === 'P2003') {
      const role = typeof roleId === 'string' && roleId ? await this.prisma.role.findUnique({ where: { id: roleId }, select: { id: true } }) : null;
      if (!role) throw new RemediationException(buildRemediation('ROLE_NOT_FOUND_OR_REMOVED', { details: { field: 'roleId' } }));
      if (departmentId) throw new RemediationException(buildRemediation('DEPARTMENT_NOT_FOUND_OR_REMOVED', { details: { field: 'departmentId' } }));
    }
    if (error?.code === 'P2002' && String(error?.meta?.target ?? '').includes('email')) {
      throw new ConflictException({ message: 'Another account was just created with this email.', code: 'EMAIL_BELONGS_TO_ACTIVE_USER' });
    }
    throw error;
  }

  private departmentInput(value: unknown): string | null {
    return typeof value === 'string' && value.trim() ? value.trim() : null;
  }

  /** Open setup issues, as warnings the form can show next to its success message. */
  private async setupWarnings(userId: string, open: SetupIssueCode[]) {
    if (!this.setupIssues) return [];
    await this.setupIssues.refreshForUser(userId, open);
    const rows = await (this.prisma as any).userSetupIssue.findMany({
      where: { userId, status: { in: ['OPEN', 'ACKNOWLEDGED'] } },
      select: { code: true },
      orderBy: { firstDetectedAt: 'asc' },
    }).catch(() => []);
    return (rows as Array<{ code: string }>).map((r) => r.code);
  }

  private companyDate(): string {
    const timezone = process.env.COMPANY_TIMEZONE || 'Asia/Kolkata';
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  }

  private exactlyOne<T>(rows: T[], label: string): T {
    if (rows.length !== 1) {
      throw new BadRequestException(
        rows.length === 0
          ? `Attendance onboarding is unavailable: no active ${label} is configured`
          : `Attendance onboarding is unavailable: multiple active ${label} records are configured`,
      );
    }
    return rows[0];
  }

  private async attendanceDefaults(
    tx: Prisma.TransactionClient,
    joiningDate: Date,
  ): Promise<any> {
    // Phase 3 policy continuity. The profile starts on the joining date, never
    // before the company baseline, and every family resolves by the same rule
    // the attendance readers use: the version covering the date (the latest
    // one when versions overlap), else the predecessor across a gap, else the
    // earliest version as the baseline. Only a family with no version at all
    // is missing. A future (SCHEDULED) version never governs before its date.
    const joining = joiningDate.toISOString().slice(0, 10);
    const startDate = joining < POLICY_BASELINE_DATE ? POLICY_BASELINE_DATE : joining;
    const effectiveFrom = new Date(`${startDate}T00:00:00.000Z`);
    const usable = { status: { in: [...GOVERNING_POLICY_STATUSES] } };
    const window = {
      effectiveFrom: { lte: effectiveFrom },
      OR: [{ effectiveTo: null }, { effectiveTo: { gte: effectiveFrom } }],
    };
    const newestFirst = [{ effectiveFrom: 'desc' as const }, { id: 'desc' as const }];

    const configurationWarnings: string[] = [];
    const asCandidate = (r: any) => ({
      id: r.id,
      version: r.version ?? null,
      effectiveFrom: r.effectiveFrom ? new Date(r.effectiveFrom).toISOString().slice(0, 10) : POLICY_BASELINE_DATE,
      effectiveTo: r.effectiveTo ? new Date(r.effectiveTo).toISOString().slice(0, 10) : null,
      row: r,
    });
    const resolveFamily = async (label: string, delegate: any, base: Record<string, unknown>) => {
      const covering = await delegate.findMany({ where: { ...base, ...window }, orderBy: newestFirst, take: 2 });
      if (covering.length > 1) configurationWarnings.push(`${label}_OVERLAP`);
      if (covering.length > 0) return covering[0];
      // Nothing covers the joining date: continue across a gap or apply the
      // baseline, and say so. Never a refusal on its own.
      const all = await delegate.findMany({ where: base });
      const resolution = resolveContinuousPolicy((all ?? []).map(asCandidate), startDate);
      if (resolution.health && resolution.health !== 'NO_POLICY') configurationWarnings.push(`${label}_${resolution.health}`);
      return (resolution.policy as any)?.row ?? null;
    };

    const shift = await resolveFamily('SHIFT_POLICY', tx.shiftPolicy, { ...usable, category: AttendanceCategory.REGULAR_EMPLOYEE });
    const leavePolicy = await resolveFamily('LEAVE_POLICY', tx.leavePolicy, usable);
    const calendar = await resolveFamily('HOLIDAY_CALENDAR', tx.holidayCalendar, usable);
    // isActive is the only approval signal an unversioned weekly-off row has.
    const weeklyOff = await resolveFamily('WEEKLY_OFF_POLICY', tx.weeklyOffPolicy, { isActive: true });

    let attendancePolicy: any = shift
      ? await tx.attendancePolicy.findFirst({ where: { id: shift.attendancePolicyId, ...usable, ...window } })
      : null;
    if (shift && !attendancePolicy && typeof (tx.attendancePolicy as any).findUnique === 'function') {
      // The shift's attendance policy series, by continuity.
      const series = await tx.attendancePolicy.findUnique({ where: { id: shift.attendancePolicyId }, select: { policyKey: true } });
      if (series) {
        attendancePolicy = await resolveFamily('ATTENDANCE_POLICY', tx.attendancePolicy, { ...usable, policyKey: series.policyKey });
      }
    }

    const missing = [
      shift ? null : 'regular shift policy',
      attendancePolicy || !shift ? null : 'attendance policy for the shift',
      leavePolicy ? null : 'leave policy',
      calendar ? null : 'holiday calendar',
      weeklyOff ? null : 'weekly-off policy',
    ].filter((value): value is string => value !== null);
    if (missing.length > 0) {
      throw new BadRequestException(
        `Attendance onboarding is unavailable: no applicable ${missing.join(', ')} is configured`,
      );
    }

    let assignedAttendanceLocationId: string | null = null;
    if (attendancePolicy.geoFenceEnabled) {
      const locations = await tx.attendanceLocation.findMany({ where: { isActive: true }, take: 2 });
      assignedAttendanceLocationId = this.exactlyOne(locations, 'attendance location').id;
    }

    return {
      shift,
      leavePolicy,
      calendar,
      weeklyOff,
      assignedAttendanceLocationId,
      configurationWarnings,
      /** When the attendance profile starts: the joining date, never before the baseline. */
      effectiveFrom,
    };
  }

  /**
   * Account creation must not depend on attendance policy administration being
   * complete. A valid bundle still creates the profile atomically; a missing,
   * overlapping or otherwise unresolved bundle creates a visible setup issue
   * instead. Unexpected database/runtime failures are not swallowed.
   */
  private async attendanceDefaultsForOnboarding(tx: Prisma.TransactionClient, effectiveFrom: Date) {
    try {
      const defaults = await this.attendanceDefaults(tx, effectiveFrom);
      return {
        defaults,
        setupPending: defaults.configurationWarnings.length > 0,
        reasonCodes: defaults.configurationWarnings,
      } as const;
    } catch (error) {
      if (!(error instanceof BadRequestException)) throw error;
      return { defaults: null, setupPending: true, reasonCodes: ['POLICY_BUNDLE_UNAVAILABLE'] } as const;
    }
  }

  private async recordAttendanceSetupPending(tx: Prisma.TransactionClient, userId: string, actorId?: string, reasonCodes: string[] = ['POLICY_BUNDLE_UNAVAILABLE']) {
    const now = new Date();
    await tx.userSetupIssue.upsert({
      where: { dedupeKey: `user:${userId}:attendance-policy-setup` },
      create: {
        id: randomUUID(),
        userId,
        code: 'ATTENDANCE_POLICY_SETUP_PENDING',
        domain: 'ATTENDANCE',
        severity: 'WARNING',
        remediationClass: 'ADMIN_FIXABLE_FRONTEND',
        dedupeKey: `user:${userId}:attendance-policy-setup`,
        details: { reasonCodes },
      },
      update: {
        status: 'OPEN',
        lastDetectedAt: now,
        resolvedAt: null,
        resolvedById: null,
        details: { reasonCodes },
      },
    });

    // Announced after commit by UserSetupIssuesService, through the
    // notification service, so channel preferences apply (B9).
    void actorId;
  }

  async findAll(query: { search?: string; departmentId?: string; roleId?: string; page?: number; limit?: number }, requester?: any) {
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(query.limit) || 50));
    const skip = (page - 1) * limit;

    const where: any = {};
    if (query.search) {
      where.OR = [
        { name: { contains: query.search, mode: 'insensitive' } },
        { email: { contains: query.search, mode: 'insensitive' } },
      ];
    }
    if (query.departmentId) where.departmentId = query.departmentId;
    if (query.roleId) where.roleId = query.roleId;
    // Top-bar department: its members, the managers who head it, and the admin.
    const viewDept = viewDepartmentOf(requester);
    if (viewDept) {
      // The top-bar department replaces any page department filter.
      delete where.departmentId;
      where.AND = [...(where.AND ?? []), viewDepartmentPeopleWhere(viewDept, requester.id)];
    }

    if (requester && !this.accessPolicy.isHrOrAdmin(requester)) {
      const roleName = this.accessPolicy.roleName(requester);
      if (['MANAGER', 'TEAM_LEAD'].includes(roleName)) {
        const deptIds = await this.accessPolicy.managedDepartmentIds(requester);
        if (deptIds.length > 0) where.departmentId = { in: deptIds };
        else where.id = requester.id;
      } else {
        where.id = requester.id;
      }
    }

    const [total, rawUsers] = await Promise.all([
      this.prisma.user.count({ where }),
      this.prisma.user.findMany({
        where,
        include: { role: true, department: true },
        orderBy: { name: 'asc' },
        skip,
        take: limit,
      }),
    ]);

    // Archived status comes from the audit trail, in ONE batched query rather
    // than per row. It used to be inferred from the anonymised email address,
    // which only worked because archival destroyed the name.
    const lifecycleEvents: Array<{ entityId: string; timestamp: Date; action: string }> =
      rawUsers.length
        ? await (this.prisma as any).operationalEvent.findMany({
            where: {
              entityType: 'User',
              entityId: { in: rawUsers.map((u: any) => u.id) },
              action: {
                in: [...UsersService.ARCHIVE_ACTIONS, ...UsersService.REACTIVATE_ACTIONS],
              },
            },
            orderBy: { timestamp: 'desc' },
            select: { entityId: true, timestamp: true, action: true },
          })
        : [];

    // Newest first, so the first event seen for a user IS their latest
    // transition. A reactivation cancels an earlier archival.
    const archivedAtById = new Map<string, Date>();
    const settled = new Set<string>();
    for (const e of lifecycleEvents) {
      if (settled.has(e.entityId)) continue;
      settled.add(e.entityId);
      if (UsersService.ARCHIVE_ACTIONS.includes(e.action)) {
        archivedAtById.set(e.entityId, e.timestamp);
      }
    }

    const users = rawUsers.map((u) => ({
      ...this.accessPolicy.safeUser(u),
      archivedAt: archivedAtById.get(u.id)?.toISOString() ?? null,
    }));
    return { users, total, page, limit, totalPages: Math.ceil(total / limit) };
  }

  async findOne(id: string, requester?: any) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      include: { role: true, department: true },
    });
    if (!user) throw new NotFoundException('User not found');
    if (requester) {
      this.accessPolicy.assertAllowed(
        await this.accessPolicy.canViewUser(requester, user),
        'You do not have permission to view this user',
      );
    }
    return this.accessPolicy.safeUser(user);
  }

  // Collaboration presence is a user preference. It never writes to
  // currentStatus or WorkSession, which remain attendance-owned.
  async getAvailability(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { availabilityStatus: true, availabilityExpiresAt: true, currentStatus: true },
    });
    if (!user) throw new NotFoundException('User not found');
    const activeOverride = user.availabilityStatus !== 'AUTO' &&
      (!user.availabilityExpiresAt || user.availabilityExpiresAt.getTime() > Date.now());
    const workdayStatus = user.currentStatus;
    const automaticStatus = workdayStatus === 'WORKING' ? 'AVAILABLE'
      : workdayStatus === 'ON_BREAK' ? 'BE_RIGHT_BACK'
      : workdayStatus === 'IDLE' ? 'AWAY'
      : 'APPEAR_OFFLINE';
    return {
      selectedStatus: activeOverride ? user.availabilityStatus : 'AUTO',
      effectiveStatus: activeOverride ? user.availabilityStatus : automaticStatus,
      expiresAt: activeOverride ? user.availabilityExpiresAt : null,
      workdayStatus,
    };
  }

  async setAvailability(userId: string, status: string, durationMinutes?: number | null) {
    const allowed = ['AUTO', 'AVAILABLE', 'BUSY', 'DO_NOT_DISTURB', 'BE_RIGHT_BACK', 'AWAY', 'APPEAR_OFFLINE'];
    if (!allowed.includes(status)) throw new BadRequestException('Invalid availability status');
    if (durationMinutes !== undefined && durationMinutes !== null &&
      (![60, 240, 480].includes(durationMinutes))) {
      throw new BadRequestException('Invalid availability duration');
    }
    const expiresAt = status !== 'AUTO' && durationMinutes
      ? new Date(Date.now() + durationMinutes * 60_000) : null;
    await this.prisma.user.update({
      where: { id: userId },
      data: { availabilityStatus: status, availabilityExpiresAt: expiresAt },
    });
    return this.getAvailability(userId);
  }

  async create(
    data: {
      name: string;
      email: string;
      password?: string | null;
      roleId: string;
      departmentId?: string | null;
      joiningDate?: string | Date;
      /** Company Employee ID (OWN0027); empty -> the next TE number. */
      employeeId?: string | null;
    },
    actorId?: string,
    options: {
      /**
       * Invitation-first (Phase 0C): no administrator-chosen password. The
       * account gets a random credential nobody knows (only its hash is
       * stored, never shown, returned, logged or emailed) and cannot sign in
       * until the person sets their own password through the invitation.
       */
      inviteFirst?: boolean;
      /** Runs inside the creation transaction, e.g. saving Sales CRM access. */
      inTransaction?: (tx: Prisma.TransactionClient, created: { id: string }) => Promise<void>;
    } = {},
  ) {
    // Identity is validated in one place, in the same way for Create User,
    // Reactivate and Rehire (B1). Values are never logged.
    const personName = this.personName(data?.name);
    const email = this.normalizedEmail(data?.email);
    const inviteFirst = options.inviteFirst === true;
    if (!inviteFirst) this.assertPassword(data?.password);
    const departmentId = this.departmentInput(data?.departmentId);

    // Role authority and attendance applicability are separate decisions.
    // Every human account created through this administration workflow must be
    // attendance-ready, including Team Lead, Manager, Admin and Super Admin.
    // An exemption must be an explicit attendance-profile decision; it must
    // never be inferred from the user's role.
    const joiningDate = this.joiningDate(data.joiningDate);
    const scheduled = joiningDate.toISOString().slice(0, 10) > this.companyDate();

    const hashedPassword = await bcrypt.hash(inviteFirst ? randomBytes(48).toString('base64url') : (data.password as string), 10);
    const user = await this.prisma.$transaction(async (tx) => {
      await this.assertEmailAvailable(tx, email);
      await this.assertRoleAndDepartment(tx, data.roleId, departmentId);
      // Attendance setup is important but is not authority to refuse an
      // employee account. Missing/ambiguous policy configuration becomes a
      // setup issue; unrelated access remains available.
      const onboarding = await this.attendanceDefaultsForOnboarding(tx, joiningDate);
      const created = await tx.user.create({
        data: {
          name: personName,
          roleId: data.roleId,
          departmentId,
          email,
          joiningDate,
          password: hashedPassword,
          ...(inviteFirst ? { passwordSetupRequired: true, mustChangePassword: false } : {}),
          isActive: !scheduled,
          employmentState: scheduled ? 'SCHEDULED_TO_JOIN' : 'ACTIVE',
          scheduledActivationOn: scheduled ? joiningDate : null,
        },
        include: { role: true, department: true },
      });
      // HR may type the company Employee ID (OWN0027); otherwise Apex gives the next TE number, which HR can change later.
      const companyId = normaliseCompanyId(data.employeeId);
      if (companyId) {
        if (!COMPANY_ID_PATTERN.test(companyId)) throw new BadRequestException('Employee ID must be OWN followed by 4 digits, like OWN0027.');
        const holder = await tx.user.findFirst({ where: { employeeId: companyId }, select: { name: true } });
        if (holder) throw new BadRequestException(`${companyId} already belongs to ${holder.name.trim()}.`);
        await tx.user.update({ where: { id: created.id }, data: { employeeId: companyId } });
      }
      const allocated = companyId ? [{ employeeId: companyId }] : await tx.$queryRaw<Array<{ employeeId: string }>>`
        SELECT "apex_assign_employee_id"(${created.id}, NULL) AS "employeeId"
      `;
      await tx.employmentPeriod.create({
        data: {
          id: randomUUID(),
          userId: created.id,
          startDate: joiningDate,
          startReason: 'NEW_HIRE',
          createdById: actorId ?? null,
        },
      });

      if (onboarding.defaults) {
        const defaults = onboarding.defaults;
        await tx.employeeAttendanceProfile.create({
          data: {
            userId: created.id,
            category: AttendanceCategory.REGULAR_EMPLOYEE,
            attendanceRequired: true,
            assignedShiftId: defaults.shift.id,
            assignedLeavePolicyId: defaults.leavePolicy.id,
            assignedHolidayCalendarId: defaults.calendar.id,
            assignedWeeklyOffPolicyId: defaults.weeklyOff.id,
            assignedAttendanceLocationId: defaults.assignedAttendanceLocationId,
            effectiveFrom: defaults.effectiveFrom,
            effectiveTo: null,
            updatedById: actorId ?? null,
          },
        });
      }
      if (onboarding.setupPending) await this.recordAttendanceSetupPending(tx, created.id, actorId, onboarding.reasonCodes);
      if (departmentId) await this.syncDepartment(tx, created.id, actorId ?? created.id, 'USER_CREATED', 'Initial department membership for a new user.');
      if (options.inTransaction) await options.inTransaction(tx, { id: created.id });
      return { ...created, employeeId: allocated[0]?.employeeId ?? created.employeeId ?? null };
    }).catch((error) => this.translateCommitError(error, data.roleId, departmentId));
    this.eventLogger.log({
      actorId: actorId ?? user.id,
      entityType: 'User',
      entityId: user.id,
      action: OperationalAction.USER_CREATED,
      metadata: { name: user.name, email: user.email, roleId: user.roleId },
    }).catch(() => {});
    // Setup gaps are warnings shown with the success, never a failure (B9).
    const setupWarnings = await this.setupWarnings(user.id, ['DEPARTMENT_MISSING', 'HIERARCHY_MISSING']);
    const { password, ...result } = user;
    return { ...result, setupWarnings };
  }

  /**
   * Brings a DEACTIVATED person back (B6): the same user, the same employment
   * period and joining date, with all history kept. Archived people come back
   * through Rehire, which starts a new employment period; someone scheduled to
   * join activates on their joining date. Sessions and reset codes issued
   * before the reactivation stop working (sessionsRevokedAt).
   */
  async reactivate(userId: string, data: { roleId?: string; departmentId?: string | null } | undefined, actorId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, name: true, isActive: true, isSystemAccount: true, roleId: true, departmentId: true, employmentState: true, scheduledActivationOn: true, joiningDate: true },
    });
    if (!user) throw new NotFoundException('User not found');
    if (user.isSystemAccount) throw new ForbiddenException('This is a system account and cannot be reactivated.');
    if (userId === actorId) throw new ForbiddenException('Cannot reactivate your own account');
    if (user.isActive) throw new BadRequestException(`${user.name} is already active.`);
    if (user.employmentState === 'SCHEDULED_TO_JOIN') {
      throw new BadRequestException({
        message: `${user.name} has not joined yet. The account activates on ${user.scheduledActivationOn?.toISOString().slice(0, 10) ?? 'their joining date'}.`,
        code: 'USER_SCHEDULED_TO_JOIN',
      });
    }
    if (await this.archivedAt(userId)) {
      throw new BadRequestException({ message: `${user.name} is archived. Use Rehire to bring them back.`, code: 'USER_IS_ARCHIVED' });
    }
    const roleId = typeof data?.roleId === 'string' && data.roleId ? data.roleId : user.roleId;
    const departmentId = data && 'departmentId' in data ? this.departmentInput(data.departmentId) : user.departmentId;
    // Deactivated before their joining date: they go back to waiting for it,
    // not straight in.
    const joinsLater = !!user.joiningDate && user.joiningDate.toISOString().slice(0, 10) > this.companyDate();

    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "users" WHERE id = ${userId} FOR UPDATE`;
      const running = await (tx as any).userLifecycleOperation.count({ where: { userId, state: { in: ['RUNNING', 'VERIFIED_FOR_DELETE'] } } });
      if (running > 0) throw new ConflictException('An archive, rehire or deletion is running for this user.');
      const latest = await (tx as any).operationalEvent.findFirst({
        where: { entityType: 'User', entityId: userId, action: { in: [...UsersService.ARCHIVE_ACTIONS, ...UsersService.REACTIVATE_ACTIONS] } },
        orderBy: { timestamp: 'desc' },
        select: { action: true },
      });
      if (latest && UsersService.ARCHIVE_ACTIONS.includes(latest.action)) {
        throw new BadRequestException({ message: `${user.name} is archived. Use Rehire to bring them back.`, code: 'USER_IS_ARCHIVED' });
      }
      await this.assertRoleAndDepartment(tx, roleId, departmentId);
      const row = await tx.user.update({
        where: { id: userId },
        data: {
          isActive: !joinsLater,
          employmentState: joinsLater ? 'SCHEDULED_TO_JOIN' : 'ACTIVE',
          scheduledActivationOn: joinsLater ? user.joiningDate : null,
          // Back at work, so the earlier last working day no longer applies.
          lastWorkingDate: null,
          roleId,
          departmentId,
          sessionsRevokedAt: new Date(),
        },
        include: { role: true, department: true },
      });
      if (departmentId) await this.syncDepartment(tx, userId, actorId, 'USER_REACTIVATED', 'Department membership aligned on reactivation.');
      // Phase 3: a new attendance profile from the return date, continuing the
      // last one's assignments. Nothing covers the days they were inactive.
      if (!joinsLater) {
        const today = this.companyDate();
        const reopened = await reopenProfileFrom(tx, userId, today, actorId);
        const covered = reopened ?? (await tx.employeeAttendanceProfile.findFirst({
          where: { userId, effectiveFrom: { lte: new Date(`${today}T00:00:00.000Z`) }, OR: [{ effectiveTo: null }, { effectiveTo: { gte: new Date(`${today}T00:00:00.000Z`) } }] },
          select: { id: true },
        }));
        if (!covered) await this.recordAttendanceSetupPending(tx, userId, actorId, ['PROFILE_MISSING_ON_REACTIVATION']);
      }
      await (tx as any).operationalEvent.create({
        data: {
          actorId,
          entityType: 'User',
          entityId: userId,
          action: OperationalAction.USER_REACTIVATED,
          fromState: 'DEACTIVATED',
          toState: joinsLater ? 'SCHEDULED_TO_JOIN' : 'ACTIVE',
          metadata: {
            reasonCode: 'USER_REACTIVATED',
            counts: {},
            eventSchemaVersion: 1,
            previousRoleId: user.roleId,
            previousDepartmentId: user.departmentId,
            roleId,
            departmentId,
          },
        },
      });
      return row;
    }).catch((error) => this.translateCommitError(error, roleId, departmentId));

    const setupWarnings = await this.setupWarnings(userId, ['DEPARTMENT_MISSING', 'HIERARCHY_MISSING']);
    const { password, ...result } = updated as any;
    return { ...result, setupWarnings };
  }

  /**
   * Brings an archived or deactivated person back as an active user: the SAME
   * account, so their earlier tickets, attendance, leave and audit trail stay
   * attached to them.
   *
   * The new employment starts on the rehire date. Any attendance profile still
   * open from before is closed the day before, and a new one opens on the
   * rehire date from today's active policies -- exactly what create() assigns.
   * The previous joining and last working dates are kept on the reactivation
   * event, which also clears the archived state (lifecycle is the latest
   * transition). All of it commits together or not at all.
   */
  async rehire(
    userId: string,
    data: { password: string; roleId: string; departmentId?: string | null; joiningDate?: string | Date; name?: string; email?: string },
    actorId: string,
  ) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, name: true, email: true, isActive: true, isSystemAccount: true, roleId: true, departmentId: true, joiningDate: true, lastWorkingDate: true },
    });
    if (!user) throw new NotFoundException('User not found');
    if (user.isSystemAccount) throw new ForbiddenException('This is a system account and cannot be rehired.');
    if (userId === actorId) throw new ForbiddenException('Cannot rehire your own account');
    if (user.isActive) throw new BadRequestException(`${user.name} is already active.`);
    // Rehire is for archived people only (B7). A deactivated person keeps
    // their employment period and comes back through Reactivate.
    if (!(await this.archivedAt(userId))) {
      throw new BadRequestException({
        message: `${user.name} is not archived. Use Reactivate to bring back a deactivated account.`,
        code: 'USER_NOT_ARCHIVED',
      });
    }
    // The email may stay or change, but identity is always normalized and
    // checked case-insensitively in exactly the same way as Create User.
    const email = this.normalizedEmail(data?.email ?? user.email);
    this.assertPassword(data?.password);
    const departmentId = this.departmentInput(data?.departmentId);
    const joiningDate = this.joiningDate(data.joiningDate);
    const scheduled = joiningDate.toISOString().slice(0, 10) > this.companyDate();
    const name = typeof data.name === 'string' && data.name.trim() ? data.name.trim() : undefined;
    const hashedPassword = await bcrypt.hash(data.password, 10);

    // One lifecycle operation per person at a time: a rehire cannot race an
    // archive or a permanent deletion (partial unique index on in-flight ops).
    const operationId = randomUUID();
    try {
      await (this.prisma as any).userLifecycleOperation.create({
        data: { id: operationId, userId, kind: 'REHIRE', state: 'RUNNING', actorId, idempotencyKey: randomUUID() },
      });
    } catch (err: any) {
      if (err?.code === 'P2002') throw new ConflictException('Another archive, rehire or deletion is already running for this user.');
      throw err;
    }

    let rehired: any;
    try {
      rehired = await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "users" WHERE id = ${userId} FOR UPDATE`;
        const deleting = await (tx as any).userLifecycleOperation.count({
          where: { userId, kind: 'PERMANENT_DELETE', state: { in: ['RUNNING', 'VERIFIED_FOR_DELETE'] } },
        });
        if (deleting > 0) throw new ConflictException('This user is being permanently deleted.');
        await this.assertEmailAvailable(tx, email, userId);
        await this.assertRoleAndDepartment(tx, data.roleId, departmentId);
        const now = new Date();
        // Undoing an archive with the original joining date: the attendance
        // profile from before the archive is still open (archiving never closes
        // it), so it simply carries on.
        const openProfiles = await tx.employeeAttendanceProfile.findMany({
          where: { userId, effectiveTo: null },
          select: { id: true, effectiveFrom: true },
          orderBy: { effectiveFrom: 'desc' },
        });
        const reused = openProfiles.find((p) => p.effectiveFrom >= joiningDate) ?? null;
        // Otherwise a new profile starts on the rehire date, or when the
        // attendance policies start if that is later.
        const onboarding = reused
          ? { defaults: null, setupPending: false, reasonCodes: [] as string[] }
          : await this.attendanceDefaultsForOnboarding(tx, joiningDate);
        const defaults = onboarding.defaults;
        // Even when attendance setup is pending, the employment period may
        // start. Close the previous profile at the new joining boundary, but
        // do not invent policy assignments for the new period.
        const profileStart = reused ? reused.effectiveFrom : (defaults?.effectiveFrom ?? joiningDate);
        // Other profiles still in force from then on belong to the previous
        // employment. One that STARTS on or after it cannot be closed before
        // it began, so the rehire date must come later.
        const carriedOver = (await tx.employeeAttendanceProfile.findMany({
          where: { userId, OR: [{ effectiveTo: null }, { effectiveTo: { gte: profileStart } }] },
          select: { id: true, effectiveFrom: true },
        })).filter((p) => p.id !== reused?.id);
        const blocking = carriedOver.find((p) => p.effectiveFrom >= profileStart);
        if (blocking) {
          throw new BadRequestException(
            `The rehire date must be after ${blocking.effectiveFrom.toISOString().slice(0, 10)}, when their previous attendance profile started.`,
          );
        }
        const dayBefore = new Date(profileStart.getTime() - 24 * 60 * 60 * 1000);
        if (carriedOver.length > 0) {
          await tx.employeeAttendanceProfile.updateMany({
            where: { id: { in: carriedOver.map((p) => p.id) } },
            data: { effectiveTo: dayBefore, updatedById: actorId },
          });
        }

        const updated = await tx.user.update({
          where: { id: userId },
          data: {
            isActive: !scheduled,
            employmentState: scheduled ? 'SCHEDULED_TO_JOIN' : 'ACTIVE',
            scheduledActivationOn: scheduled ? joiningDate : null,
            password: hashedPassword,
            // Rehire sets a credential, so any earlier setup link is dead.
            passwordSetupRequired: false,
            roleId: data.roleId,
            departmentId,
            joiningDate,
            lastWorkingDate: null,
            // Tokens issued before the rehire stop working.
            sessionsRevokedAt: now,
            ...(name ? { name } : {}),
            email,
          },
          include: { role: true, department: true },
        });
        if (departmentId) await this.syncDepartment(tx, userId, actorId, 'USER_REHIRED', 'Department membership aligned on rehire.');
        if (defaults) await tx.employeeAttendanceProfile.create({
          data: {
            userId,
            category: AttendanceCategory.REGULAR_EMPLOYEE,
            attendanceRequired: true,
            assignedShiftId: defaults.shift.id,
            assignedLeavePolicyId: defaults.leavePolicy.id,
            assignedHolidayCalendarId: defaults.calendar.id,
            assignedWeeklyOffPolicyId: defaults.weeklyOff.id,
            assignedAttendanceLocationId: defaults.assignedAttendanceLocationId,
            effectiveFrom: profileStart,
            effectiveTo: null,
            updatedById: actorId,
          },
        });
        if (onboarding.setupPending) {
          await this.recordAttendanceSetupPending(tx, userId, actorId, onboarding.reasonCodes);
        }
        const periodDayBefore = new Date(joiningDate.getTime() - 24 * 60 * 60 * 1000);
        await tx.employmentPeriod.updateMany({
          where: { userId, endDate: null },
          data: { endDate: periodDayBefore, endReason: 'OTHER' },
        });
        await tx.employmentPeriod.create({
          data: {
            id: randomUUID(),
            userId,
            startDate: joiningDate,
            startReason: 'REHIRE',
            probationStatus: null,
            createdById: actorId,
          },
        });

        // The archive snapshot can no longer authorize a deletion: the person
        // is back, and any later archive becomes a new version.
        const usable = await (tx as any).userArchiveSnapshot.findFirst({
          where: { userId, status: { in: ['VERIFIED', 'NO_HISTORY_VERIFIED'] } },
          select: { id: true, version: true },
        });
        if (usable) {
          await (tx as any).userArchiveSnapshot.update({
            where: { id: usable.id },
            data: { status: 'INVALIDATED_REHIRED', invalidatedAt: now, invalidationReason: 'USER_REHIRED' },
          });
          await (tx as any).operationalEvent.create({
            data: {
              actorId, entityType: 'User', entityId: userId, action: 'ARCHIVE_SNAPSHOT_INVALIDATED',
              fromState: 'ARCHIVED', toState: 'ARCHIVED',
              metadata: { operationId, snapshotVersion: usable.version, reasonCode: 'USER_REHIRED', counts: {}, eventSchemaVersion: 1 },
            },
          });
        }

        // Written in the transaction, not through the fire-and-forget logger:
        // this event is what clears the archived state (readers accept both
        // USER_REHIRED and the legacy USER_REACTIVATED).
        await (tx as any).operationalEvent.create({
          data: {
            actorId,
            entityType: 'User',
            entityId: userId,
            action: 'USER_REHIRED',
            fromState: 'INACTIVE',
            toState: scheduled ? 'SCHEDULED_TO_JOIN' : 'ACTIVE',
            metadata: {
              operationId,
              snapshotVersion: usable?.version ?? null,
              reasonCode: 'USER_REHIRED',
              counts: { closedProfiles: carriedOver.length, reusedProfile: reused ? 1 : 0 },
              eventSchemaVersion: 1,
              rehire: true,
              previousJoiningDate: user.joiningDate?.toISOString().slice(0, 10) ?? null,
              previousLastWorkingDate: user.lastWorkingDate?.toISOString().slice(0, 10) ?? null,
              previousRoleId: user.roleId,
              previousDepartmentId: user.departmentId,
              joiningDate: joiningDate.toISOString().slice(0, 10),
              roleId: data.roleId,
              departmentId,
              closedProfiles: carriedOver.length,
              reusedProfileId: reused?.id ?? null,
              attendanceProfileStart: reused || defaults ? profileStart.toISOString().slice(0, 10) : null,
              attendanceSetupPending: onboarding.setupPending,
              scheduledActivationOn: scheduled ? joiningDate.toISOString().slice(0, 10) : null,
            },
          },
        });
        return updated;
      }).catch((error) => this.translateCommitError(error, data.roleId, departmentId));
      await (this.prisma as any).userLifecycleOperation.update({
        where: { id: operationId },
        data: { state: 'COMPLETED', result: { reasonCode: 'USER_REHIRED' } },
      });
    } catch (err) {
      await (this.prisma as any).userLifecycleOperation.update({
        where: { id: operationId },
        data: { state: 'FAILED', result: { reasonCode: 'REHIRE_FAILED' } },
      }).catch(() => undefined);
      throw err;
    }

    const setupWarnings = await this.setupWarnings(userId, ['DEPARTMENT_MISSING', 'HIERARCHY_MISSING']);
    const { password, ...result } = rehired;
    return { ...result, setupWarnings };
  }

  /**
   * Everything an administrator may change about somebody else's account.
   *
   * A WHITELIST, not documentation. The controller takes `@Body() body: any`
   * and this method used to hand it straight to `prisma.user.update({ data })`,
   * so any column on User was settable through PUT /users/:id -- including
   * `password`, `ctcAnnual` and `basicSalary`. The TypeScript signature listing
   * eight fields looked like a restriction and enforced nothing at runtime.
   *
   * `isHR` is on this list deliberately. It is the field that actually grants
   * HR authority -- isHrOrAdmin() reads it, and there is no HR role in the
   * canonical ladder -- so without it there was no supported way to appoint an
   * HR user at all, short of writing to the database by hand.
   */
  /**
   * Everything the profile screen may legitimately write.
   *
   * Scalars only. No relation objects, no ids that decide authority, no
   * timestamps the database owns. Derived from the User model's own columns:
   * personal details, employment details and payroll/statutory -- the three
   * sections that screen actually edits.
   *
   * `roleId`, `isHR` and `isActive` are deliberately ABSENT. Authority changes
   * belong to the audited admin update path, so a form that looks like it is
   * editing a phone number can never quietly grant HR authority.
   */
  /**
   * The lifecycle vocabulary, in one place.
   *
   * Two archive names because archival now writes USER_ARCHIVED_AFTER_BACKUP
   * and accounts retired before that carry USER_ARCHIVED -- both mean archived.
   * Reactivation cancels either, and the most recent transition is what counts.
   */
  static readonly ARCHIVE_ACTIONS = ['USER_ARCHIVED_AFTER_BACKUP', 'USER_ARCHIVED'];
  /** Legacy and canonical names: latest-wins readers accept both. */
  static readonly REACTIVATE_ACTIONS = ['USER_REACTIVATED', 'USER_REHIRED'];

  private static readonly PROFILE_FIELDS = [
    // Personal
    'name', 'phone', 'dateOfBirth', 'gender', 'bloodGroup',
    'currentAddress', 'permanentAddress', 'bio', 'avatar', 'photoUrl',
    'emergencyName', 'emergencyPhone', 'emergencyRelation',
    // Employment
    'designation', 'employmentType', 'workMode', 'shiftTiming',
    'workLocation', 'userLocation', 'reportingManager', 'teamLeadName',
    'joiningDate', 'probationPeriod', 'lastWorkingDate',
    // HR enters these per person (owner, 9 Dec 2026). Null = not recorded; no automatic default.
    'probationEndsOn', 'contractEndsOn', 'internshipStartedOn',
    // Payroll and statutory. Already logged as sensitive access below.
    'ctcAnnual', 'basicSalary', 'salaryStructure', 'bankName', 'accountNumber',
    'ifscCode', 'accountHolderName', 'paymentMode', 'panNumber', 'aadhaarNumber',
    'uanNumber', 'pfApplicable', 'esicApplicable', 'professionalTax', 'taxRegime',
  ] as const;

  private static readonly UPDATABLE_FIELDS = [
    'name',
    // `email` is DELIBERATELY ABSENT. A login email is an identity, and
    // changing one has to be validated, deduplicated and audited with a
    // reason -- which adminCorrectEmail() does and this general-purpose route
    // does not. Allowing it here made the Account & Access screen a second,
    // unaudited way to reassign somebody's identity.
    'roleId',
    'departmentId',
    'isActive',
    'isHR',
    'avatar',
    'photoUrl',
    'bio',
  ] as const;

  async update(
    id: string,
    data: {
      name?: string;
      email?: string;
      roleId?: string;
      departmentId?: string;
      isActive?: boolean;
      /** HR authority. Read by isHrOrAdmin() across attendance, payroll and leave. */
      isHR?: boolean;
      avatar?: string;
      photoUrl?: string | null;
      bio?: string;
    },
    actorId?: string,
  ) {
    await this.assertNotSystemAccount(id);
    const clean: Record<string, unknown> = {};
    for (const field of UsersService.UPDATABLE_FIELDS) {
      if (data?.[field] !== undefined) clean[field] = data[field];
    }
    // An archived person comes back only through Rehire, which starts a new
    // employment period and invalidates the archive snapshot. The plain
    // reactivate toggle stays for ordinary deactivation.
    if (clean.isActive === true && (await this.archivedAt(id))) {
      throw new BadRequestException('This user is archived. Use Rehire to bring them back.');
    }
    // Reactivation revokes sessions and reset codes and re-checks role and
    // department, so it is never a plain field edit (B6).
    if (clean.isActive === true) {
      const current = await this.prisma.user.findUnique({ where: { id }, select: { isActive: true } });
      if (current?.isActive === false) {
        throw new BadRequestException({ message: 'This user is deactivated. Use Reactivate to bring them back.', code: 'USE_REACTIVATE' });
      }
    }

    // Phase 4: a primary department or base role change is a TRANSFER, with an
    // impact preview, effective dating and rerouting -- never a field edit --
    // once the transfer workflow is enabled. Until then the legacy edit stays,
    // so departments can still be corrected during the rollout window.
    let departmentChanged = false;
    if (clean.departmentId !== undefined || clean.roleId !== undefined) {
      const current = await this.prisma.user.findUnique({ where: { id }, select: { departmentId: true, roleId: true } });
      const deptChanged = clean.departmentId !== undefined && (clean.departmentId || null) !== (current?.departmentId ?? null);
      departmentChanged = deptChanged;
      const roleChanged = clean.roleId !== undefined && clean.roleId !== current?.roleId;
      if ((deptChanged || roleChanged) && this.capabilities && (await this.capabilities.isEnabled('transfer'))) {
        throw new ConflictException({
          statusCode: 409,
          code: 'USE_TRANSFER_WORKFLOW',
          message: 'Change the department or role with Transfer, which previews the impact first. Other changes in this form were not saved.',
        });
      }
    }

    // Administrative deactivation goes through the one lifecycle-safe helper
    // (D11): profile closed, sessions revoked, handoffs cancelled, audit in the
    // same transaction. The EmploymentPeriod stays open (Reactivate continues it).
    if (clean.isActive === false) {
      const { isActive: _ignored, ...rest } = clean;
      return this.remove(id, actorId, rest);
    }

    // HR AUTHORITY MAY BE COMBINED WITH ANY ROLE EXCEPT SUPER ADMIN.
    //
    // ADMIN + isHR is the HR ADMIN: ordinary Admin powers plus the HR set. That
    // combination was briefly refused here on the reasoning that it was
    // redundant; it is not, and the refusal is gone.
    //
    // SUPER_ADMIN + isHR stays refused. Super Admin is the account that
    // administers the system, and HR is an authority over the workforce; the
    // flag would grant it nothing while implying a workforce role it does not
    // hold. Nothing in the system reads the combination, so allowing it would
    // record a fact that means nothing.
    //
    // The role is resolved from the payload when the same request also changes
    // it, so setting both at once cannot slip through by reading the old one.
    if (clean.isHR === true) {
      const roleId =
        (clean.roleId as string | undefined) ??
        (await this.prisma.user.findUnique({ where: { id }, select: { roleId: true } }))?.roleId;

      const role = roleId
        ? await this.prisma.role.findUnique({ where: { id: roleId }, select: { name: true } })
        : null;

      if (role?.name === 'SUPER_ADMIN') {
        throw new BadRequestException(
          'HR authority cannot be combined with SUPER_ADMIN. Use ADMIN for an HR administrator.',
        );
      }
    }

    // A department change also aligns the organisation projection, in the same transaction. Other edits are unchanged.
    // An unchanged department performs no membership or audit write.
    const user = departmentChanged
      ? await this.prisma.$transaction(async (tx) => {
          const row = await tx.user.update({ where: { id }, data: clean, include: { role: true, department: true } });
          if (row.departmentId) await this.syncDepartment(tx, id, actorId ?? id, 'USER_DEPARTMENT_EDITED', 'Department membership aligned after a department edit.');
          return row;
        })
      : await this.prisma.user.update({
          where: { id },
          data: clean,
          include: { role: true, department: true },
        });

    // Granting or removing HR authority is a privilege change, not an edit, and
    // is recorded as one so it is findable in the audit trail later.
    // A LIFECYCLE CHANGE IS NOT AN EDIT.
    //
    // Reactivation happens through this generic update -- the Users list simply
    // sets isActive -- and it used to log USER_UPDATED. Since archived state is
    // read from the lifecycle events, a reactivation that left no transition
    // was invisible: the account came back but still read as archived, with no
    // way to clear it.
    const privilegeChange = clean.roleId !== undefined || clean.isHR !== undefined;
    const action =
      clean.isActive === true
        ? OperationalAction.USER_REACTIVATED
        : clean.isActive === false
          ? OperationalAction.USER_DEACTIVATED
          : privilegeChange
            ? OperationalAction.USER_ROLE_CHANGED
            : OperationalAction.USER_UPDATED;
    this.eventLogger.log({
      actorId: actorId ?? id,
      entityType: 'User',
      entityId: id,
      action,
      metadata: {
        fields: Object.keys(clean),
        ...(clean.isHR !== undefined ? { isHR: clean.isHR } : {}),
      },
    }).catch(() => {});
    const { password, ...result } = user;
    return result;
  }

  async uploadPhoto(userId: string, file?: Express.Multer.File): Promise<{ photoUrl: string }> {
    if (!file?.buffer?.length || file.size > 2 * 1024 * 1024 || file.buffer.length > 2 * 1024 * 1024) {
      throw new BadRequestException('Profile photo must be at most 2 MB');
    }
    const bytes = file.buffer;
    const isJpeg = bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    const isPng = bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    if (!((file.mimetype === 'image/jpeg' && isJpeg) || (file.mimetype === 'image/png' && isPng))) {
      throw new BadRequestException('Use a valid JPG or PNG profile photo');
    }
    const photoUrl = `data:${file.mimetype};base64,${file.buffer.toString('base64')}`;
    await this.prisma.user.update({ where: { id: userId }, data: { photoUrl } });
    this.eventLogger.log({
      actorId: userId,
      entityType: 'User',
      entityId: userId,
      action: OperationalAction.PHOTO_UPLOADED,
    }).catch(() => {});
    return { photoUrl };
  }

  async removePhoto(userId: string) {
    await this.prisma.user.update({ where: { id: userId }, data: { photoUrl: null } });
    this.eventLogger.log({
      actorId: userId,
      entityType: 'User',
      entityId: userId,
      action: OperationalAction.PHOTO_REMOVED,
    }).catch(() => {});
    return { success: true };
  }

  async resetPassword(id: string, newPassword: string) {
    // Same 8–128 rule as creating a user; a missing body is a 400, not a 500.
    this.assertPassword(newPassword);
    await this.assertNotSystemAccount(id);
    const hashedPassword = await bcrypt.hash(newPassword, 10);
    // A password reset by an administrator signs the person out everywhere.
    // It also completes a pending invitation-first setup: any open setup link
    // stops working, so only one credential is ever live.
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id }, data: { password: hashedPassword, sessionsRevokedAt: now, passwordSetupRequired: false } });
      await tx.userInvitation.updateMany({ where: { userId: id, status: 'ACTIVE' }, data: { status: 'REVOKED', revokedAt: now, revokedReason: 'PASSWORD_SET_BY_ADMIN' } });
    });
    return { message: 'Password reset successfully' };
  }

  async remove(id: string, actorId?: string, otherFields: Record<string, unknown> = {}) {
    await this.assertNotSystemAccount(id);
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "users" WHERE id = ${id} FOR UPDATE`;
      // Plain edits sent alongside isActive:false (PUT) are saved first.
      if (Object.keys(otherFields).length > 0) await tx.user.update({ where: { id }, data: otherFields as any });
      // Phase 3/4: the attendance profile ends on the recorded last working day
      // when that has passed, else today, so no profile covers the inactive gap
      // and no absence can be generated for it.
      const today = this.companyDate();
      const person = await tx.user.findUnique({ where: { id }, select: { lastWorkingDate: true } });
      const left = person?.lastWorkingDate?.toISOString().slice(0, 10);
      const lastDay = left && left < today ? left : today;
      await deactivateUser(tx, { userId: id, reason: 'DEACTIVATION', lastDay, actorId: actorId ?? null, now, source: 'USERS_API' });
      // A profile that starts after that last working day must not stay open.
      if (lastDay < today) await closeProfilesAt(tx, id, today, actorId ?? null);
    });
    this.gateway?.disconnectUser?.(id);
    return { message: 'User deactivated' };
  }

  async getMyTeam(userId: string, roleName: string) {
    const me = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!me) return [];

    // Managers see all users in their managed departments
    if (roleName === 'MANAGER') {
      const managedAccess = await (this.prisma as any).managerDeptAccess.findMany({
        where: { managerId: userId },
        select: { departmentId: true },
      });
      const deptIds: string[] = managedAccess.map((a: any) => a.departmentId as string);
      if (me.departmentId) deptIds.push(me.departmentId);
      const uniqueDeptIds: string[] = [...new Set(deptIds)];
      if (uniqueDeptIds.length === 0) return [];
      // Manually filter by dept since findAll doesn't support multi-dept
      const users = await this.prisma.user.findMany({
        // The manager is listed too.
        where: { OR: [{ departmentId: { in: uniqueDeptIds } }, { id: userId }], isActive: true, isSystemAccount: false },
        include: { role: true, department: true },
        orderBy: { name: 'asc' },
      });
      return users.map((u) => this.accessPolicy.directoryUser(u));
    }

    // Team Lead / Employee → same department
    if (!me.departmentId) return [];
    const users = await this.prisma.user.findMany({
      where: { departmentId: me.departmentId, isActive: true, isSystemAccount: false, id: { not: userId } },
      include: { role: true, department: true },
      orderBy: { name: 'asc' },
    });
    return users.map((u) => this.accessPolicy.directoryUser(u));
  }

  async getDirectory(requester?: any) {
    // Fetch all active users with role + dept
    const where: any = { isActive: true, isSystemAccount: false };
    // Top-bar department: its members, the managers who head it, and the admin.
    const viewDept = viewDepartmentOf(requester);
    if (viewDept) where.AND = [viewDepartmentPeopleWhere(viewDept, requester.id)];
    if (requester && !this.accessPolicy.isHrOrAdmin(requester)) {
      const deptIds = await this.accessPolicy.managedDepartmentIds(requester);
      if (deptIds.length > 0) where.departmentId = { in: deptIds };
      else where.id = requester.id;
    }
    const users = await this.prisma.user.findMany({
      where,
      include: { role: true, department: true },
      orderBy: [{ department: { name: 'asc' } }, { name: 'asc' }],
    });

    // Open ticket counts per user (single query)
    const openCounts = await this.prisma.ticket.groupBy({
      by: ['assignedToId'],
      where: {
        assignedToId: { not: null },
        status: { notIn: ['PENDING_APPROVAL', 'DONE', 'CLOSED'] },
      },
      _count: { id: true },
    });
    const countMap: Record<string, number> = {};
    openCounts.forEach((r) => { if (r.assignedToId) countMap[r.assignedToId] = r._count.id; });

    return users.map((u) => ({
      ...this.accessPolicy.directoryUser(u),
      ticketCount: countMap[u.id] ?? 0,
    }));
  }

  async getStats() {
    const [total, active, byRole, byDept] = await Promise.all([
      this.prisma.user.count(),
      this.prisma.user.count({ where: { isActive: true } }),
      this.prisma.user.groupBy({ by: ['roleId'], _count: true }),
      this.prisma.user.groupBy({ by: ['departmentId'], _count: true }),
    ]);
    return { total, active, inactive: total - active, byRole, byDept };
  }

  private async logSensitiveAccess(requesterId: string, action: string, targetUserId: string, details?: object) {
    try {
      await this.prisma.activityLog.create({
        data: {
          userId: requesterId,
          action,
          entityType: 'User',
          entityId: targetUserId,
          details: details ?? {},
        },
      });
    } catch (e) {
      console.warn('[AUDIT] Could not log sensitive access:', action, e);
    }
  }

  async getProfile(requesterId: string, targetUserId: string) {
    const requester = await this.prisma.user.findUnique({
      where: { id: requesterId },
      include: { role: true, department: true },
    });
    const target = await this.prisma.user.findUnique({
      where: { id: targetUserId },
      include: { role: true, department: true, employeeDocuments: true },
    });
    if (!target) throw new NotFoundException('User not found');
    if (!requester) throw new ForbiddenException('Not authorized');
    this.accessPolicy.assertAllowed(
      await this.accessPolicy.canViewUser(requester, target),
      'You do not have permission to view this profile',
    );

    const roleName = (requester?.role as any)?.name ?? '';
    const isHR = (requester as any)?.isHR;
    const canSeeFull = ['SUPER_ADMIN', 'ADMIN'].includes(roleName) || isHR;
    const isOwnProfile = requesterId === targetUserId;

    const managerDeptIds = roleName === 'MANAGER' ? await this.accessPolicy.managedDepartmentIds(requester) : [];
    const isManagerOfDept = roleName === 'MANAGER' && Boolean(target.departmentId && managerDeptIds.includes(target.departmentId));
    const isTeamLead = roleName === 'TEAM_LEAD' && requester?.departmentId === target.departmentId;

    if (canSeeFull) {
      await this.logSensitiveAccess(requesterId, 'VIEW_PAYROLL_DATA', targetUserId);
      const { password, employeeDocuments, ...result } = target as any;
      return result;
    }

    if (isOwnProfile) {
      return this.accessPolicy.maskPayrollForSelf(target as any);
    }

    if (isManagerOfDept) {
      const { password, ctcAnnual, basicSalary, accountNumber, panNumber, aadhaarNumber, uanNumber,
        bankName, ifscCode, accountHolderName, salaryStructure, pfApplicable, esicApplicable,
        professionalTax, taxRegime, hrNotes, legalName, personalEmail, phone, dateOfBirth, gender,
        bloodGroup, currentAddress, permanentAddress, emergencyName, emergencyPhone, emergencyRelation,
        ...rest } = target as any;
      return rest;
    }

    if (isTeamLead) {
      return {
        id: target.id, name: target.name, email: target.email, avatar: target.avatar,
        designation: (target as any).designation, department: (target as any).department,
        role: target.role, workMode: (target as any).workMode, shiftTiming: (target as any).shiftTiming,
        employmentType: (target as any).employmentType, joiningDate: (target as any).joiningDate,
      };
    }

    // Default: public fields only
    return {
      id: target.id, name: target.name, email: target.email,
      avatar: target.avatar, role: target.role, department: (target as any).department,
      designation: (target as any).designation,
    };
  }

  async updateProfile(requesterId: string, targetUserId: string, dto: any) {
    const requester = await this.prisma.user.findUnique({
      where: { id: requesterId },
      include: { role: true },
    });
    const target = await this.prisma.user.findUnique({ where: { id: targetUserId }, include: { role: true, department: true } });
    if (!target) throw new NotFoundException('User not found');
    if (!requester) throw new ForbiddenException('Not authorized');
    const roleName = (requester?.role as any)?.name ?? '';
    const isHR = (requester as any)?.isHR;
    const canEditAll = ['SUPER_ADMIN', 'ADMIN'].includes(roleName) || isHR;
    const isOwnProfile = requesterId === targetUserId;

    if ('employeeId' in (dto ?? {}) && dto.employeeId !== target.employeeId) {
      throw new BadRequestException('Change the Employee ID with Change Employee ID on the profile; it needs a reason and is logged.');
    }

    const PAYROLL_FIELDS = ['ctcAnnual','basicSalary','salaryStructure','bankName',
      'accountNumber','ifscCode','accountHolderName','paymentMode','panNumber',
      'aadhaarNumber','uanNumber','pfApplicable','esicApplicable','professionalTax','taxRegime'];

    const OFFICIAL_PERSONAL_FIELDS = ['legalName', 'phone', 'personalEmail', 'currentAddress', 'permanentAddress',
      'emergencyName', 'emergencyPhone', 'emergencyRelation', 'bloodGroup', 'gender', 'dateOfBirth'];

    const changedOfficialPersonalFields = OFFICIAL_PERSONAL_FIELDS.filter((field) => {
      if (!(field in (dto ?? {}))) return false;
      const incoming = dto[field] === '' || dto[field] === undefined ? null : dto[field];
      const current = (target as any)[field] ?? null;
      if (field === 'dateOfBirth') {
        const incomingDate = incoming ? new Date(incoming).toISOString().slice(0, 10) : null;
        const currentDate = current ? new Date(current).toISOString().slice(0, 10) : null;
        return incomingDate !== currentDate;
      }
      return String(incoming ?? '') !== String(current ?? '');
    });
    if (changedOfficialPersonalFields.length > 0) {
      throw new BadRequestException('Official personal details must be changed through a personal information request');
    }

    let data: any = {};

    if (canEditAll) {
      // AN ALLOW-LIST, NOT A DENY-LIST.
      //
      // This used to be `{ ...dto }` with three fields deleted. The profile
      // screen sends the WHOLE profile object back, including the `role` and
      // `department` RELATION objects, and Prisma rejects a raw nested object
      // where it expects connect/update syntax -- which is the "Internal server
      // error" seen when saving Employment Details. Deleting three known-bad
      // keys could never catch that, because the problem is everything else.
      //
      // Authority is deliberately absent from this list. roleId and isHR are
      // changed through the audited admin update path, never through a profile
      // save, so an HR-authority grant can never ride in on a form that looks
      // like it is only editing a phone number.
      for (const field of UsersService.PROFILE_FIELDS) {
        if (field in dto) data[field] = dto[field];
      }

      // These dates may be cleared: an empty value stores "not recorded".
      for (const field of ['probationEndsOn', 'contractEndsOn', 'internshipStartedOn', 'lastWorkingDate']) {
        if (field in data && (data[field] === '' || data[field] === undefined)) data[field] = null;
      }

      // A date input sends "2026-06-01". Prisma wants a Date or a full ISO-8601
      // instant and rejects a date-only string outright, so an HR user filling
      // in a joining date got the same opaque 500 as the relation objects did.
      //
      // Midnight UTC, the canonical form for a date-only value and what is
      // already stored. It reads as 05:30 IST on the same calendar day, well
      // clear of the 18:30 UTC boundary where a stored instant would start
      // reporting the NEXT business date -- the hazard that makes joiningDate
      // worth being careful with, since attendance coverage keys off it.
      for (const field of ['dateOfBirth', 'joiningDate', 'lastWorkingDate', 'probationEndsOn', 'contractEndsOn', 'internshipStartedOn']) {
        const value = data[field];
        if (typeof value !== 'string' || value === '') continue;
        const iso = /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00.000Z` : value;
        const parsed = new Date(iso);
        if (Number.isNaN(parsed.getTime())) {
          throw new BadRequestException(`${field} is not a valid date.`);
        }
        data[field] = parsed;
      }
      // Owner, 9 Dec 2026: a probation or contract end date must fall after the
      // joining date (the one sent in this save, else the stored one).
      const joinedOn: Date | null = data.joiningDate instanceof Date ? data.joiningDate : (target.joiningDate ?? null);
      for (const field of ['probationEndsOn', 'contractEndsOn']) {
        if (joinedOn && data[field] instanceof Date && data[field].getTime() <= new Date(joinedOn).getTime()) {
          throw new BadRequestException(`${field === 'probationEndsOn' ? 'Probation' : 'Contract'} end date must be after the joining date.`);
        }
      }
      if (joinedOn && data.internshipStartedOn instanceof Date && data.internshipStartedOn.getTime() > new Date(joinedOn).getTime()) {
        throw new BadRequestException('Internship start date cannot be after the joining date.');
      }
      if (joinedOn && data.lastWorkingDate instanceof Date && data.lastWorkingDate.getTime() < new Date(joinedOn).getTime()) {
        throw new BadRequestException('Last working day cannot be before the joining date.');
      }
      // Login email is corrected only through the dedicated, audited
      // adminCorrectEmail() path (validated, deduped, logged) — never through
      // this general-purpose profile save.
      delete data.email;

      // Nobody reports to themselves. Observed in production, and it corrupts
      // hierarchy, scope resolution and approval routing wherever it is read.
      const selfManager = ['reportingManager', 'teamLeadName'].filter(
        (f) => data[f] && target.employeeId && data[f] === target.employeeId,
      );
      if (selfManager.length > 0) {
        throw new BadRequestException(
          'A user cannot be their own reporting manager or team lead.',
        );
      }
      const payrollChanged = PAYROLL_FIELDS.filter((f) => f in dto);
      if (payrollChanged.length > 0) {
        await this.logSensitiveAccess(requesterId, 'EDIT_PAYROLL_DATA', targetUserId, { fieldsChanged: payrollChanged });
      }
    } else if (isOwnProfile) {
      // Personalization is handled by PATCH /users/me. Official identity,
      // contact, address and emergency data require the audited HR workflow.
      for (const field of ['name', 'bio', 'avatar', 'photoUrl']) {
        if (field in dto) data[field] = dto[field];
      }
    } else {
      throw new ForbiddenException('Not authorized to edit this profile');
    }

    const updated = await this.prisma.user.update({
      where: { id: targetUserId },
      data,
      include: { role: true, department: true },
    });
    const { password, ...result } = updated as any;
    return result;
  }

  // Admin/SuperAdmin-only correction of a user's login email — separate from
  // updateProfile() because it needs its own validation, duplicate check, and a
  // dedicated audit trail (old/new email + reason). Never changes id, password,
  // or role. The route is already guarded to ADMIN/SUPER_ADMIN, but this is a
  // sensitive identity-correcting action, so the role is re-checked here too.
  async adminCorrectEmail(actorId: string, targetUserId: string, newEmail: string, reason: string) {
    const actor = await this.prisma.user.findUnique({ where: { id: actorId }, include: { role: true } });
    if (!actor) throw new ForbiddenException('Not authorized');
    const actorRoleName = (actor.role as any)?.name ?? '';
    if (!['ADMIN', 'SUPER_ADMIN'].includes(actorRoleName)) {
      throw new ForbiddenException('Only Admins or Super Admins can correct a user’s login email');
    }

    await this.assertNotSystemAccount(targetUserId);
    const target = await this.prisma.user.findUnique({ where: { id: targetUserId } });
    if (!target) throw new NotFoundException('User not found');

    if (!reason || !reason.trim()) {
      throw new BadRequestException('A reason for this correction is required');
    }
    if (!newEmail || !newEmail.trim()) {
      throw new BadRequestException('New login email is required');
    }

    const trimmedReason = reason.trim();
    const trimmedEmail = newEmail.trim().toLowerCase();
    const EMAIL_FORMAT = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!EMAIL_FORMAT.test(trimmedEmail)) {
      throw new BadRequestException('New login email is not a valid email address');
    }

    const oldEmail = target.email;
    if (trimmedEmail === oldEmail.toLowerCase()) {
      throw new BadRequestException('New email must be different from the current login email');
    }

    const duplicate = await this.prisma.user.findFirst({
      where: { email: { equals: trimmedEmail, mode: 'insensitive' }, id: { not: targetUserId } },
    });
    if (duplicate) {
      throw new ConflictException('This email is already in use by another user');
    }

    const updated = await this.prisma.user.update({
      where: { id: targetUserId },
      data: { email: trimmedEmail },
      include: { role: true, department: true },
    });

    this.eventLogger.log({
      actorId,
      entityType: 'User',
      entityId: targetUserId,
      action: OperationalAction.ADMIN_USER_EMAIL_CORRECTED,
      metadata: { oldEmail, newEmail: trimmedEmail, reason: trimmedReason },
    }).catch(() => {});

    return {
      id: updated.id,
      name: updated.name,
      email: updated.email,
      avatar: updated.avatar,
      role: updated.role,
      department: updated.department,
      isActive: updated.isActive,
      employeeId: (updated as any).employeeId,
    };
  }

  async uploadDocument(requesterId: string, targetUserId: string, file: Express.Multer.File | undefined, documentType: string) {
    if (!file?.buffer?.length || file.size > 5 * 1024 * 1024 || file.buffer.length > 5 * 1024 * 1024) {
      throw new BadRequestException('Document must be no larger than 5 MB');
    }
    const bytes = file.buffer;
    const isJpeg = bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    const isPng = bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    const isPdf = bytes.length >= 4 && bytes.subarray(0, 4).toString('ascii') === '%PDF';
    if (!((file.mimetype === 'image/jpeg' && isJpeg) || (file.mimetype === 'image/png' && isPng) || (file.mimetype === 'application/pdf' && isPdf))) {
      throw new BadRequestException('Use a valid PDF, JPG or PNG document');
    }
    if (typeof documentType !== 'string' || !documentType.trim() || documentType.length > 100) {
      throw new BadRequestException('Document type is required');
    }
    const requester = await this.prisma.user.findUnique({ where: { id: requesterId }, include: { role: true } });
    const target = await this.prisma.user.findUnique({ where: { id: targetUserId }, include: { role: true, department: true } });
    if (!target) throw new NotFoundException('User not found');
    if (!requester) throw new ForbiddenException('Not authorized');

    this.accessPolicy.assertAllowed(
      this.accessPolicy.canUploadDocuments(requester, target),
      'Cannot upload documents for this user',
    );

    const fileUrl = `data:${file.mimetype};base64,${file.buffer.toString('base64')}`;

    const doc = await (this.prisma as any).employeeDocument.create({
      data: {
        userId: targetUserId,
        documentType,
        fileName: file.originalname,
        fileUrl,
        fileSize: file.size,
        mimeType: file.mimetype,
        verificationStatus: 'Pending',
      },
    });

    this.eventLogger.log({
      actorId: requesterId,
      entityType: 'EmployeeDocument',
      entityId: doc.id,
      action: OperationalAction.DOCUMENT_UPLOADED,
      metadata: { targetUserId, documentType, fileName: file.originalname },
    }).catch(() => {});

    // Sync the user's avatar/photo when (and only when) the uploaded document is
    // their Profile Photo. photoUrl is the canonical avatar field — the shared
    // UserAvatar, team page, profile page and navbar all render it — so writing
    // it here makes the admin-uploaded photo appear everywhere. All other
    // document types (Aadhaar, PAN, …) never touch the avatar.
    if (isProfilePhotoType(documentType)) {
      await this.prisma.user.update({
        where: { id: targetUserId },
        data: { photoUrl: fileUrl },
      });
      this.eventLogger.log({
        actorId: requesterId,
        entityType: 'User',
        entityId: targetUserId,
        action: OperationalAction.PHOTO_UPLOADED,
      }).catch(() => {});
    }

    return { document: doc };
  }

  async deleteDocument(requesterId: string, targetUserId: string, docId: string) {
    const requester = await this.prisma.user.findUnique({ where: { id: requesterId }, include: { role: true } });
    const target = await this.prisma.user.findUnique({ where: { id: targetUserId }, include: { role: true, department: true } });
    if (!target) throw new NotFoundException('User not found');
    if (!requester) throw new ForbiddenException('Not authorized');

    this.accessPolicy.assertAllowed(
      this.accessPolicy.canUploadDocuments(requester, target), // Assuming same permission as upload
      'Cannot delete documents for this user',
    );

    const doc = await (this.prisma as any).employeeDocument.findFirst({ where: { id: docId, userId: targetUserId } });
    if (!doc) throw new NotFoundException('Document not found');

    await (this.prisma as any).employeeDocument.delete({ where: { id: docId } });

    this.eventLogger.log({
      actorId: requesterId,
      entityType: 'EmployeeDocument',
      entityId: doc.id,
      action: OperationalAction.DOCUMENT_DELETED,
      metadata: { targetUserId, documentType: doc.documentType, fileName: doc.fileName },
    }).catch(() => {});

    return { success: true };
  }

  async verifyDocument(requesterId: string, userId: string, docId: string, status: string, rejectionReason?: string) {
    const requester = await this.prisma.user.findUnique({ where: { id: requesterId }, include: { role: true } });
    if (!requester) throw new ForbiddenException('Not authorized');

    this.accessPolicy.assertAllowed(
      this.accessPolicy.canVerifyDocuments(requester),
      'Only HR/Admin can verify documents',
    );

    const existing = await (this.prisma as any).employeeDocument.findFirst({
      where: { id: docId, userId },
    });
    if (!existing) throw new NotFoundException('Document not found');

    const doc = await (this.prisma as any).employeeDocument.update({
      where: { id: docId },
      data: {
        verificationStatus: status,
        verifiedBy: requester?.name,
        verifiedAt: new Date(),
        rejectionReason: status === 'REJECTED' ? rejectionReason : null,
      },
    });

    await this.logSensitiveAccess(requesterId, status === 'VERIFIED' ? 'DOCUMENT_VERIFIED' : 'DOCUMENT_REJECTED', userId, { docId });
    return { document: doc };
  }

  async getDocuments(requesterId: string, targetUserId: string) {
    const requester = await this.prisma.user.findUnique({ where: { id: requesterId }, include: { role: true } });
    const target = await this.prisma.user.findUnique({ where: { id: targetUserId }, include: { role: true, department: true } });
    if (!target) throw new NotFoundException('User not found');
    if (!requester) throw new ForbiddenException('Not authorized');

    this.accessPolicy.assertAllowed(
      this.accessPolicy.canViewDocuments(requester, target),
      'Not authorized to view documents',
    );

    return (this.prisma as any).employeeDocument.findMany({
      where: { userId: targetUserId },
      orderBy: { uploadedAt: 'desc' },
    });
  }

  // ── Per-user preferences (notification + ticket defaults) ─────────────────
  // Stored in AppSetting with key `user-prefs-{userId}` — no schema migration needed.

  async getPreferences(userId: string): Promise<any> {
    const row = await this.prisma.appSetting.findUnique({
      where: { key: `user-prefs-${userId}` },
    });
    return row ? (row.value as any) : {};
  }

  async savePreferences(userId: string, prefs: any, actor?: any): Promise<any> {
    if (!prefs || typeof prefs !== 'object' || Array.isArray(prefs)) {
      throw new BadRequestException('Preferences must be an object');
    }
    if (VIEW_SCOPE_PREF in prefs) {
      const scope = prefs[VIEW_SCOPE_PREF];
      if (!isAdminRole(actor)) throw new ForbiddenException('Only Admins and Super Admins can set a default department');
      if (!scope || typeof scope !== 'object' || typeof scope.enabled !== 'boolean' ||
        !(scope.departmentId === null || typeof scope.departmentId === 'string') ||
        (scope.enabled && !scope.departmentId)) {
        throw new BadRequestException('Invalid default department setting');
      }
      if (scope.departmentId && !(await this.prisma.department.findUnique({ where: { id: scope.departmentId }, select: { id: true } }))) {
        throw new BadRequestException('Department not found');
      }
      prefs = { ...prefs, [VIEW_SCOPE_PREF]: { enabled: scope.enabled, departmentId: scope.departmentId } };
    }
    // Phase 1: `channels` is validated, never stored as sent.
    if (prefs && typeof prefs === 'object' && 'channels' in prefs) {
      const channels = sanitizeChannels(prefs.channels);
      prefs = { ...prefs };
      if (channels) prefs.channels = channels;
      else delete prefs.channels;
    }
    if ('teamSettings' in prefs) {
      const team = prefs.teamSettings;
      if (!team || typeof team !== 'object' || Array.isArray(team) ||
        typeof team.showTeamOverview !== 'boolean' ||
        typeof team.highlightApproachingSla !== 'boolean' ||
        !['comfortable', 'compact'].includes(team.dashboardDensity) ||
        typeof team.requireAssignee !== 'boolean' ||
        typeof team.requireDueDate !== 'boolean' ||
        typeof team.reassignRequiresReason !== 'boolean' ||
        !['warn', 'block'].includes(team.workloadGuardrail) ||
        ![4, 8, 24].includes(team.escalationWindowHours) ||
        typeof team.notifyOnUnassigned !== 'boolean' ||
        !['reporting_manager', 'team_lead'].includes(team.approvalRoute)) {
        throw new BadRequestException('Invalid team operation settings');
      }
      prefs = { ...prefs, teamSettings: {
        showTeamOverview: team.showTeamOverview,
        highlightApproachingSla: team.highlightApproachingSla,
        dashboardDensity: team.dashboardDensity,
        requireAssignee: team.requireAssignee,
        requireDueDate: team.requireDueDate,
        reassignRequiresReason: team.reassignRequiresReason,
        workloadGuardrail: team.workloadGuardrail,
        escalationWindowHours: team.escalationWindowHours,
        notifyOnUnassigned: team.notifyOnUnassigned,
        approvalRoute: team.approvalRoute,
      } };
    }
    // Independent settings screens must not erase each other's keys. Serializable
    // read/merge/write also prevents two simultaneous saves from losing a group.
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        return await this.prisma.$transaction(async (tx) => {
          const key = `user-prefs-${userId}`;
          const current = await tx.appSetting.findUnique({ where: { key } });
          const merged = { ...((current?.value as object) ?? {}), ...prefs };
          const saved = await tx.appSetting.upsert({
            where: { key },
            create: { key, value: merged, updatedBy: userId },
            update: { value: merged, updatedBy: userId },
          });
          return saved.value;
        }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
      } catch (error: any) {
        if (attempt === 2 || !['P2034', 'P2002'].includes(error?.code)) throw error;
      }
    }
    throw new ConflictException('Could not save preferences; please retry');
  }

  /**
   * When this account was archived, or null.
   *
   * Read from the audit trail rather than a column. Archival already writes an
   * immutable OperationalEvent, the table is indexed on (entityType, entityId),
   * and that event is the authoritative record of the act -- so a second
   * boolean would only be a copy that could disagree with it. It also needs no
   * migration, and production is already at 46.
   *
   * This REPLACES the previous marker, which was the anonymised email address:
   * `archived-<id>@apex.local`. Detecting archival by reading a destroyed name
   * only worked because the name was destroyed.
   */
  async archivedAt(userId: string): Promise<Date | null> {
    const latest = await (this.prisma as any).operationalEvent.findFirst({
      where: {
        entityType: 'User',
        entityId: userId,
        action: { in: [...UsersService.ARCHIVE_ACTIONS, ...UsersService.REACTIVATE_ACTIONS] },
      },
      // NEWEST FIRST. Reading the oldest archive event would mark a
      // reactivated account as archived for ever: archive -> reactivate ->
      // still archived, with no way back. Lifecycle is the LATEST transition,
      // not whether one ever happened.
      orderBy: { timestamp: 'desc' },
      select: { timestamp: true, action: true },
    });

    if (!latest) return null;
    return UsersService.ARCHIVE_ACTIONS.includes(latest.action) ? latest.timestamp : null;
  }

  async generateBackup(userId: string, actorId: string): Promise<{ buffer: Buffer; filename: string }> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { role: true, department: true },
    });
    if (!user) throw new NotFoundException('User not found');

    const [
      createdTickets,
      assignedTickets,
      comments,
      workSessions,
      breakLogs,
      leaveRequests,
      notifications,
      activityLogs,
      operationalEvents,
      managedDepts,
      projectMembers,
      employeeDocuments,
      // ── Attendance V1 ────────────────────────────────────────────────────
      // The archive claimed to preserve a user's history while exporting none
      // of this. The delete modal even counted Attendance Events as a reason
      // the account could not be removed, and then left them out of the backup
      // taken to justify removing it.
      dailyAttendance,
      attendanceEvents,
      punchEvidence,
      regularizations,
      compOffCredits,
    ] = await Promise.all([
      this.prisma.ticket.findMany({ where: { createdById: userId }, orderBy: { createdAt: 'desc' }, take: 500 }),
      this.prisma.ticket.findMany({ where: { assignedToId: userId }, orderBy: { createdAt: 'desc' }, take: 500 }),
      this.prisma.comment.findMany({ where: { authorId: userId }, orderBy: { createdAt: 'desc' }, take: 500 }),
      this.prisma.workSession.findMany({ where: { userId }, orderBy: { date: 'desc' }, take: 365 }),
      this.prisma.breakLog.findMany({ where: { userId }, orderBy: { startAt: 'desc' }, take: 500 }),
      this.prisma.leaveRequest.findMany({ where: { userId }, orderBy: { createdAt: 'desc' } }),
      this.prisma.notification.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 200 }),
      this.prisma.activityLog.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 200 }),
      (this.prisma as any).operationalEvent.findMany({ where: { actorId: userId }, orderBy: { timestamp: 'desc' }, take: 200 }),
      (this.prisma as any).managerDeptAccess.findMany({ where: { managerId: userId }, include: { department: { select: { name: true } } } }),
      this.prisma.projectMember.findMany({ where: { userId }, include: { project: { select: { projectId: true, name: true, status: true } } } }),
      (this.prisma as any).employeeDocument.findMany({ where: { userId }, orderBy: { uploadedAt: 'desc' } }),
      (this.prisma as any).dailyAttendance.findMany({ where: { userId }, orderBy: { date: 'desc' } }),
      (this.prisma as any).attendanceEvent.findMany({ where: { userId }, orderBy: { timestamp: 'desc' } }),
      (this.prisma as any).attendancePunchEvidence.findMany({ where: { userId }, orderBy: { serverOccurredAt: 'desc' } }),
      (this.prisma as any).attendanceRegularization.findMany({
        where: { OR: [{ userId }, { createdById: userId }] },
        orderBy: { createdAt: 'desc' },
      }),
      (this.prisma as any).compOffCredit.findMany({ where: { employeeId: userId }, orderBy: { earnedAt: 'desc' } }),
    ]);

    const fmt = (v: any): string => {
      if (v == null) return '';
      if (v instanceof Date) return v.toISOString().replace('T', ' ').replace(/\.\d{3}Z$/, ' UTC');
      return String(v);
    };

    // Appends a grey italic placeholder when a data sheet has zero records
    const noRecords = (ws: any) => {
      const r = ws.addRow(['No records found']);
      r.getCell(1).font = { italic: true };
    };

    const wb = new Workbook();
    wb.creator = 'Apex OS';
    wb.created = new Date();

    // ── Sheet 1: Backup Overview ─────────────────────────────────────────────
    const wsSummary = wb.addWorksheet('Backup Overview');
    wsSummary.getColumn(1).width = 36;
    wsSummary.getColumn(2).width = 56;

    // Section: User Information
    const uiHdr = wsSummary.addRow(['USER INFORMATION', '']);
    uiHdr.font = { bold: true };

    [
      ['Name', user.name],
      ['Email', user.email],
      ['Role', (user.role as any)?.name ?? ''],
      ['Department', (user.department as any)?.name ?? 'Unassigned'],
      ['Status', user.isActive ? 'Active' : 'Inactive (Deactivated)'],
      ['Employee ID', user.employeeId ?? '—'],
      ['Backup Generated At', fmt(new Date())],
    ].forEach(([label, value]) => wsSummary.addRow([label, value]));

    wsSummary.addRow([]);

    const noteRow = wsSummary.addRow([
      'Note',
      'This backup was generated before user deactivation/permanent deletion. Historical records are preserved for audit and compliance.',
    ]);
    noteRow.getCell(1).font = { bold: true };
    noteRow.getCell(2).font = { italic: true };

    wsSummary.addRow([]);

    // Section: Record Counts
    const rcHdr = wsSummary.addRow(['RECORD COUNTS', '']);
    rcHdr.font = { bold: true };

    const countColsHdr = wsSummary.addRow(['Sheet', 'Record Count']);
    countColsHdr.font = { bold: true };

    [
      ['Tickets Created', createdTickets.length],
      ['Tickets Assigned', assignedTickets.length],
      ['Comments', comments.length],
      ['Work Sessions', workSessions.length],
      ['Break Logs', breakLogs.length],
      ['Leave Requests', leaveRequests.length],
      ['Notifications', notifications.length],
      ['Activity Logs', activityLogs.length],
      ['Operational Events', operationalEvents.length],
      ['Manager Dept Access', managedDepts.length],
      ['Project Memberships', projectMembers.length],
      ['Documents Metadata', employeeDocuments.length],
      ['Daily Attendance', dailyAttendance.length],
      ['Attendance Events', attendanceEvents.length],
      ['Punch Evidence', punchEvidence.length],
      ['Attendance Corrections', regularizations.length],
      ['Comp-Off Credits', compOffCredits.length],
    ].forEach(([sheet, count]) => wsSummary.addRow([sheet, count]));

    // ── Sheet 2: User Profile ────────────────────────────────────────────────
    const wsProfile = wb.addWorksheet('User Profile');
    wsProfile.columns = [
      { header: 'Field', key: 'f', width: 35 },
      { header: 'Value', key: 'v', width: 60 },
    ];
    wsProfile.getRow(1).font = { bold: true };
    wsProfile.views = [{ state: 'frozen', ySplit: 1 }];
    ([
      ['ID', user.id], ['Name', user.name], ['Email', user.email],
      ['Phone', user.phone], ['Date of Birth', fmt(user.dateOfBirth)],
      ['Gender', user.gender], ['Blood Group', user.bloodGroup],
      ['Current Address', user.currentAddress], ['Permanent Address', user.permanentAddress],
      ['Emergency Name', user.emergencyName], ['Emergency Phone', user.emergencyPhone],
      ['Emergency Relation', user.emergencyRelation], ['Employee ID', user.employeeId],
      ['Designation', user.designation], ['Employment Type', user.employmentType],
      ['Work Mode', user.workMode], ['Shift Timing', user.shiftTiming],
      ['Work Location', user.workLocation], ['User Location', user.userLocation],
      ['Reporting Manager', user.reportingManager], ['Team Lead', user.teamLeadName],
      ['Joining Date', fmt(user.joiningDate)], ['Probation Period', user.probationPeriod],
      ['CTC Annual', user.ctcAnnual], ['Basic Salary', user.basicSalary],
      ['Salary Structure', user.salaryStructure], ['Bank Name', user.bankName],
      ['Account Number', user.accountNumber], ['IFSC Code', user.ifscCode],
      ['Account Holder', user.accountHolderName], ['Payment Mode', user.paymentMode],
      ['PAN Number', user.panNumber], ['Aadhaar Number', user.aadhaarNumber],
      ['UAN Number', user.uanNumber], ['PF Applicable', fmt(user.pfApplicable)],
      ['ESIC Applicable', fmt(user.esicApplicable)], ['Professional Tax', fmt(user.professionalTax)],
      ['Tax Regime', user.taxRegime], ['Bio', user.bio],
      ['HR Notes', user.hrNotes], ['Verified By', user.verifiedBy],
      ['Verification Date', fmt(user.verificationDate)],
      ['Created At', fmt(user.createdAt)], ['Updated At', fmt(user.updatedAt)],
    ] as [string, any][]).forEach(([f, v]) => wsProfile.addRow({ f, v: fmt(v) }));

    // Shared plain-object column definitions for both ticket sheets.
    // Using a separate const (not wsCreated.columns getter) avoids spreading
    // ExcelJS Column class instances whose header/key/width live on the prototype
    // and do not survive a plain-object spread — which caused Tickets Assigned to
    // render with blank headers when there were zero assigned tickets.
    const ticketCols = [
      { header: 'Ticket ID', key: 'ticketId', width: 15 },
      { header: 'Title', key: 'title', width: 40 },
      { header: 'Status', key: 'status', width: 14 },
      { header: 'Priority', key: 'priority', width: 12 },
      { header: 'Category', key: 'category', width: 14 },
      { header: 'Type', key: 'type', width: 14 },
      { header: 'Due Date', key: 'dueDate', width: 22 },
      { header: 'Created At', key: 'createdAt', width: 22 },
    ];
    const fmtTicket = (t: any) => ({
      ticketId: t.ticketId, title: t.title, status: t.status,
      priority: t.priority, category: t.category, type: t.type,
      dueDate: fmt(t.dueDate), createdAt: fmt(t.createdAt),
    });

    // ── Sheet 3: Tickets Created ─────────────────────────────────────────────
    const wsCreated = wb.addWorksheet('Tickets Created');
    wsCreated.columns = ticketCols;
    wsCreated.getRow(1).font = { bold: true };
    wsCreated.views = [{ state: 'frozen', ySplit: 1 }];
    if (createdTickets.length === 0) noRecords(wsCreated);
    else createdTickets.forEach((t: any) => wsCreated.addRow(fmtTicket(t)));

    // ── Sheet 4: Tickets Assigned ────────────────────────────────────────────
    const wsAssigned = wb.addWorksheet('Tickets Assigned');
    wsAssigned.columns = ticketCols.map((c) => ({ ...c }));
    wsAssigned.getRow(1).font = { bold: true };
    wsAssigned.views = [{ state: 'frozen', ySplit: 1 }];
    if (assignedTickets.length === 0) noRecords(wsAssigned);
    else assignedTickets.forEach((t: any) => wsAssigned.addRow(fmtTicket(t)));

    // ── Sheet 5: Comments ────────────────────────────────────────────────────
    const wsComments = wb.addWorksheet('Comments');
    wsComments.columns = [
      { header: 'Ticket ID', key: 'ticketId', width: 30 },
      { header: 'Comment', key: 'content', width: 60 },
      { header: 'Created At', key: 'createdAt', width: 22 },
    ];
    wsComments.getRow(1).font = { bold: true };
    wsComments.views = [{ state: 'frozen', ySplit: 1 }];
    if (comments.length === 0) noRecords(wsComments);
    else comments.forEach((c: any) => wsComments.addRow({
      ticketId: c.ticketId, content: c.content, createdAt: fmt(c.createdAt),
    }));

    // ── Sheet 6: Work Sessions ───────────────────────────────────────────────
    const wsWork = wb.addWorksheet('Work Sessions');
    wsWork.columns = [
      { header: 'Date', key: 'date', width: 14 },
      { header: 'Login At', key: 'loginAt', width: 22 },
      { header: 'Work Start', key: 'startWorkAt', width: 22 },
      { header: 'Logout At', key: 'logoutAt', width: 22 },
      { header: 'Status', key: 'status', width: 14 },
      { header: 'Work (min)', key: 'totalWorkMinutes', width: 12 },
      { header: 'Break (min)', key: 'totalBreakMinutes', width: 12 },
      { header: 'Logged (min)', key: 'totalLoggedMinutes', width: 13 },
      { header: 'Auto Closed', key: 'autoClosed', width: 12 },
    ];
    wsWork.getRow(1).font = { bold: true };
    wsWork.views = [{ state: 'frozen', ySplit: 1 }];
    if (workSessions.length === 0) noRecords(wsWork);
    else workSessions.forEach((s: any) => wsWork.addRow({
      date: fmt(s.date), loginAt: fmt(s.loginAt), startWorkAt: fmt(s.startWorkAt),
      logoutAt: fmt(s.logoutAt), status: s.status,
      totalWorkMinutes: s.totalWorkMinutes, totalBreakMinutes: s.totalBreakMinutes,
      totalLoggedMinutes: s.totalLoggedMinutes, autoClosed: s.autoClosed ? 'Yes' : 'No',
    }));

    // ── Sheet 7: Break Logs ──────────────────────────────────────────────────
    const wsBreaks = wb.addWorksheet('Break Logs');
    wsBreaks.columns = [
      { header: 'Break Type', key: 'breakType', width: 20 },
      { header: 'Start At', key: 'startAt', width: 22 },
      { header: 'End At', key: 'endAt', width: 22 },
      { header: 'Duration (min)', key: 'durationMinutes', width: 15 },
      { header: 'Note', key: 'note', width: 40 },
    ];
    wsBreaks.getRow(1).font = { bold: true };
    wsBreaks.views = [{ state: 'frozen', ySplit: 1 }];
    if (breakLogs.length === 0) noRecords(wsBreaks);
    else breakLogs.forEach((b: any) => wsBreaks.addRow({
      breakType: b.breakType, startAt: fmt(b.startAt), endAt: fmt(b.endAt),
      durationMinutes: b.durationMinutes ?? '', note: b.note ?? '',
    }));

    // ── Sheet 8: Leave Requests ──────────────────────────────────────────────
    const wsLeave = wb.addWorksheet('Leave Requests');
    wsLeave.columns = [
      { header: 'Type', key: 'type', width: 14 },
      { header: 'Start Date', key: 'startDate', width: 14 },
      { header: 'End Date', key: 'endDate', width: 14 },
      { header: 'Reason', key: 'reason', width: 40 },
      { header: 'Status', key: 'status', width: 14 },
      { header: 'Approved By', key: 'approvedBy', width: 25 },
      { header: 'Approved At', key: 'approvedAt', width: 22 },
      { header: 'Created At', key: 'createdAt', width: 22 },
    ];
    wsLeave.getRow(1).font = { bold: true };
    wsLeave.views = [{ state: 'frozen', ySplit: 1 }];
    if (leaveRequests.length === 0) noRecords(wsLeave);
    else leaveRequests.forEach((l: any) => wsLeave.addRow({
      type: l.type, startDate: fmt(l.startDate), endDate: fmt(l.endDate),
      reason: l.reason, status: l.status, approvedBy: l.approvedBy ?? '',
      approvedAt: fmt(l.approvedAt), createdAt: fmt(l.createdAt),
    }));

    // ── Sheet 9: Notifications ───────────────────────────────────────────────
    const wsNotif = wb.addWorksheet('Notifications');
    wsNotif.columns = [
      { header: 'Title', key: 'title', width: 30 },
      { header: 'Message', key: 'message', width: 50 },
      { header: 'Type', key: 'type', width: 12 },
      { header: 'Read', key: 'isRead', width: 8 },
      { header: 'Created At', key: 'createdAt', width: 22 },
    ];
    wsNotif.getRow(1).font = { bold: true };
    wsNotif.views = [{ state: 'frozen', ySplit: 1 }];
    if (notifications.length === 0) noRecords(wsNotif);
    else notifications.forEach((n: any) => wsNotif.addRow({
      title: n.title, message: n.message, type: n.type,
      isRead: n.isRead ? 'Yes' : 'No', createdAt: fmt(n.createdAt),
    }));

    // ── Sheet 10: Activity Logs ──────────────────────────────────────────────
    const wsActivity = wb.addWorksheet('Activity Logs');
    wsActivity.columns = [
      { header: 'Action', key: 'action', width: 30 },
      { header: 'Entity Type', key: 'entityType', width: 18 },
      { header: 'Entity ID', key: 'entityId', width: 30 },
      { header: 'Details', key: 'details', width: 50 },
      { header: 'Created At', key: 'createdAt', width: 22 },
    ];
    wsActivity.getRow(1).font = { bold: true };
    wsActivity.views = [{ state: 'frozen', ySplit: 1 }];
    if (activityLogs.length === 0) noRecords(wsActivity);
    else activityLogs.forEach((a: any) => wsActivity.addRow({
      action: a.action, entityType: a.entityType, entityId: a.entityId ?? '',
      details: a.details ? JSON.stringify(a.details) : '', createdAt: fmt(a.createdAt),
    }));

    // ── Sheet 11: Operational Events ─────────────────────────────────────────
    const wsOps = wb.addWorksheet('Operational Events');
    wsOps.columns = [
      { header: 'Action', key: 'action', width: 30 },
      { header: 'Entity Type', key: 'entityType', width: 18 },
      { header: 'Entity ID', key: 'entityId', width: 30 },
      { header: 'From State', key: 'fromState', width: 18 },
      { header: 'To State', key: 'toState', width: 18 },
      { header: 'Metadata', key: 'metadata', width: 50 },
      { header: 'Timestamp', key: 'timestamp', width: 22 },
    ];
    wsOps.getRow(1).font = { bold: true };
    wsOps.views = [{ state: 'frozen', ySplit: 1 }];
    if (operationalEvents.length === 0) noRecords(wsOps);
    else operationalEvents.forEach((e: any) => wsOps.addRow({
      action: e.action, entityType: e.entityType, entityId: e.entityId,
      fromState: e.fromState ?? '', toState: e.toState ?? '',
      metadata: e.metadata ? JSON.stringify(e.metadata) : '', timestamp: fmt(e.timestamp),
    }));

    // ── Sheet 12: Manager Dept Access ────────────────────────────────────────
    const wsMgr = wb.addWorksheet('Manager Dept Access');
    wsMgr.columns = [
      { header: 'Department', key: 'dept', width: 30 },
      { header: 'Access Level', key: 'accessLevel', width: 15 },
      { header: 'Since', key: 'createdAt', width: 22 },
    ];
    wsMgr.getRow(1).font = { bold: true };
    wsMgr.views = [{ state: 'frozen', ySplit: 1 }];
    if (managedDepts.length === 0) noRecords(wsMgr);
    else managedDepts.forEach((m: any) => wsMgr.addRow({
      dept: m.department?.name ?? m.departmentId,
      accessLevel: m.accessLevel, createdAt: fmt(m.createdAt),
    }));

    // ── Sheet 13: Project Memberships ────────────────────────────────────────
    const wsProj = wb.addWorksheet('Project Memberships');
    wsProj.columns = [
      { header: 'Project ID', key: 'projectId', width: 20 },
      { header: 'Project Name', key: 'name', width: 35 },
      { header: 'Project Status', key: 'status', width: 15 },
      { header: 'Member Role', key: 'role', width: 15 },
      { header: 'Joined At', key: 'joinedAt', width: 22 },
    ];
    wsProj.getRow(1).font = { bold: true };
    wsProj.views = [{ state: 'frozen', ySplit: 1 }];
    if (projectMembers.length === 0) noRecords(wsProj);
    else projectMembers.forEach((pm: any) => wsProj.addRow({
      projectId: pm.project?.projectId ?? '', name: pm.project?.name ?? '',
      status: pm.project?.status ?? '', role: pm.role, joinedAt: fmt(pm.joinedAt),
    }));

    // ── Sheet 14: Documents Metadata ─────────────────────────────────────────
    const wsDocs = wb.addWorksheet('Documents Metadata');
    wsDocs.columns = [
      { header: 'Document Type', key: 'documentType', width: 25 },
      { header: 'File Name', key: 'fileName', width: 35 },
      { header: 'Size (bytes)', key: 'fileSize', width: 13 },
      { header: 'MIME Type', key: 'mimeType', width: 25 },
      { header: 'Verification', key: 'verificationStatus', width: 18 },
      { header: 'Uploaded At', key: 'uploadedAt', width: 22 },
    ];
    wsDocs.getRow(1).font = { bold: true };
    wsDocs.views = [{ state: 'frozen', ySplit: 1 }];
    if (employeeDocuments.length === 0) noRecords(wsDocs);
    else employeeDocuments.forEach((d: any) => wsDocs.addRow({
      documentType: d.documentType, fileName: d.fileName,
      fileSize: d.fileSize ?? '', mimeType: d.mimeType ?? '',
      verificationStatus: d.verificationStatus, uploadedAt: fmt(d.uploadedAt),
    }));

    // ── Attendance V1 ────────────────────────────────────────────────────────
    // The payroll-relevant history. An archive taken to justify retiring an
    // account has to contain the records that made the account unretirable.

    const wsDaily = wb.addWorksheet('Daily Attendance');
    wsDaily.columns = [
      { header: 'Business Date', key: 'date', width: 14 },
      { header: 'Status', key: 'status', width: 22 },
      { header: 'Punch In', key: 'in', width: 22 },
      { header: 'Punch Out', key: 'out', width: 22 },
      { header: 'Presence (min)', key: 'presence', width: 14 },
      { header: 'Worked (min)', key: 'worked', width: 13 },
      { header: 'Evaluation', key: 'evalState', width: 14 },
      { header: 'Exceptions', key: 'flags', width: 40 },
      { header: 'Reason', key: 'reason', width: 26 },
      { header: 'Revision', key: 'revision', width: 9 },
    ];
    wsDaily.getRow(1).font = { bold: true };
    wsDaily.views = [{ state: 'frozen', ySplit: 1 }];
    if (dailyAttendance.length === 0) noRecords(wsDaily);
    else
      dailyAttendance.forEach((d: any) =>
        wsDaily.addRow({
          date: fmt(d.date).slice(0, 10),
          status: d.status,
          in: fmt(d.punchInAt),
          out: fmt(d.punchOutAt),
          // Presence is punch out minus punch in, and stays BLANK when either
          // is missing. Zero is a measurement; blank means unmeasurable.
          presence:
            d.punchInAt && d.punchOutAt
              ? Math.max(
                  0,
                  Math.floor(
                    (new Date(d.punchOutAt).getTime() - new Date(d.punchInAt).getTime()) / 60000,
                  ),
                )
              : '',
          worked: d.workedMinutes ?? '',
          evalState: d.evaluationState ?? '',
          flags: Array.isArray(d.exceptionFlags) ? d.exceptionFlags.join(', ') : '',
          reason: d.calculationReason ?? '',
          revision: d.revision ?? 0,
        }),
      );

    const wsAttEvents = wb.addWorksheet('Attendance Events');
    wsAttEvents.columns = [
      { header: 'Type', key: 'type', width: 18 },
      { header: 'Timestamp', key: 'ts', width: 22 },
      { header: 'Source', key: 'src', width: 12 },
      { header: 'Latitude', key: 'lat', width: 12 },
      { header: 'Longitude', key: 'lng', width: 12 },
      { header: 'Accuracy (m)', key: 'acc', width: 12 },
      { header: 'Timezone', key: 'tz', width: 18 },
    ];
    wsAttEvents.getRow(1).font = { bold: true };
    wsAttEvents.views = [{ state: 'frozen', ySplit: 1 }];
    if (attendanceEvents.length === 0) noRecords(wsAttEvents);
    else
      attendanceEvents.forEach((e: any) =>
        wsAttEvents.addRow({
          type: e.eventType,
          ts: fmt(e.timestamp),
          src: e.source ?? '',
          lat: e.latitude ?? '',
          lng: e.longitude ?? '',
          acc: e.accuracy ?? '',
          tz: e.timezone ?? '',
        }),
      );

    const wsEvidence = wb.addWorksheet('Punch Evidence');
    wsEvidence.columns = [
      { header: 'Business Date', key: 'date', width: 14 },
      { header: 'Type', key: 'type', width: 12 },
      { header: 'Server Time', key: 'server', width: 22 },
      { header: 'Client Time', key: 'client', width: 22 },
      { header: 'Source', key: 'src', width: 10 },
      { header: 'Latitude', key: 'lat', width: 12 },
      { header: 'Longitude', key: 'lng', width: 12 },
      { header: 'Accuracy (m)', key: 'acc', width: 12 },
      { header: 'Location Verdict', key: 'loc', width: 20 },
      { header: 'Distance (m)', key: 'dist', width: 12 },
      { header: 'Photo Verdict', key: 'photo', width: 16 },
      // The object key is the durable pointer to the stored image; the image
      // itself lives in the photo vault, not in this workbook.
      { header: 'Photo Object Key', key: 'key', width: 46 },
    ];
    wsEvidence.getRow(1).font = { bold: true };
    wsEvidence.views = [{ state: 'frozen', ySplit: 1 }];
    if (punchEvidence.length === 0) noRecords(wsEvidence);
    else
      punchEvidence.forEach((p: any) =>
        wsEvidence.addRow({
          date: fmt(p.businessDate).slice(0, 10),
          type: p.type,
          server: fmt(p.serverOccurredAt),
          client: fmt(p.clientCapturedAt),
          src: p.source ?? '',
          lat: p.latitude ?? '',
          lng: p.longitude ?? '',
          acc: p.accuracyMeters ?? '',
          loc: p.locationVerification ?? '',
          dist: p.distanceFromLocationMeters ?? '',
          photo: p.photoVerification ?? '',
          key: p.photoObjectKey ?? '',
        }),
      );

    const wsCorrections = wb.addWorksheet('Attendance Corrections');
    wsCorrections.columns = [
      { header: 'Business Date', key: 'date', width: 14 },
      { header: 'Request Type', key: 'type', width: 22 },
      { header: 'Entry Source', key: 'entry', width: 18 },
      { header: 'Status', key: 'status', width: 18 },
      { header: 'Role At Entry', key: 'role', width: 14 },
      { header: 'Recovery Reason', key: 'why', width: 22 },
      { header: 'Original In', key: 'origIn', width: 22 },
      { header: 'Original Out', key: 'origOut', width: 22 },
      { header: 'Requested In', key: 'reqIn', width: 22 },
      { header: 'Requested Out', key: 'reqOut', width: 22 },
      { header: 'Employee Reason', key: 'reason', width: 40 },
      { header: 'Raised For This User', key: 'own', width: 18 },
    ];
    wsCorrections.getRow(1).font = { bold: true };
    wsCorrections.views = [{ state: 'frozen', ySplit: 1 }];
    if (regularizations.length === 0) noRecords(wsCorrections);
    else
      regularizations.forEach((r: any) =>
        wsCorrections.addRow({
          date: fmt(r.date).slice(0, 10),
          type: r.requestType,
          entry: r.entrySource ?? '',
          status: r.status,
          role: r.actorRoleAtEntry ?? '',
          why: r.recoveryReason ?? '',
          // Provenance: what the record said BEFORE the correction. Recorded
          // once at creation and never recomputed, so it survives here.
          origIn: fmt(r.originalPunchIn),
          origOut: fmt(r.originalPunchOut),
          reqIn: fmt(r.requestedPunchIn),
          reqOut: fmt(r.requestedPunchOut),
          reason: r.reason ?? '',
          own: r.userId === userId ? 'Yes' : 'No (entered for another employee)',
        }),
      );

    const wsCompOff = wb.addWorksheet('Comp-Off Credits');
    wsCompOff.columns = [
      { header: 'Earned From', key: 'from', width: 14 },
      { header: 'Earned At', key: 'at', width: 22 },
      { header: 'Expires At', key: 'exp', width: 22 },
      { header: 'Used At', key: 'used', width: 22 },
      { header: 'Status', key: 'status', width: 14 },
    ];
    wsCompOff.getRow(1).font = { bold: true };
    wsCompOff.views = [{ state: 'frozen', ySplit: 1 }];
    if (compOffCredits.length === 0) noRecords(wsCompOff);
    else
      compOffCredits.forEach((c: any) =>
        wsCompOff.addRow({
          from: fmt(c.earnedFromBusinessDate).slice(0, 10),
          at: fmt(c.earnedAt),
          exp: fmt(c.expiresAt),
          used: fmt(c.usedAt),
          status: c.status,
        }),
      );

    // Log export to audit trail
    this.eventLogger.log({
      actorId,
      entityType: 'User',
      entityId: userId,
      action: OperationalAction.EXPORT_PERFORMED,
      metadata: {
        exportType: 'user_backup_xlsx',
        targetUser: user.name,
        sheets: 19,
        // Recorded so the audit trail says what the archive actually held,
        // rather than only that one was produced.
        attendanceRows: dailyAttendance.length,
        punchEvidenceRows: punchEvidence.length,
        correctionRows: regularizations.length,
      },
    }).catch(() => {});

    // writeBuffer loads the full workbook into memory before sending.
    // Acceptable at current ~50-user scale. For larger deployments, refactor
    // to accept res: Response and stream via wb.xlsx.write(res) instead.
    const raw = await wb.xlsx.writeBuffer();
    const buffer = Buffer.from(raw);
    const safeName = user.name.replace(/[^a-z0-9]/gi, '_').toLowerCase();
    const date = new Date().toISOString().split('T')[0];

    return { buffer, filename: `backup-${safeName}-${date}.xlsx` };
  }
}
