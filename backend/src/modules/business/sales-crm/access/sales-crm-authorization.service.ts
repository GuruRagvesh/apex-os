import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { EventsGateway } from '../../../platform/gateway/events.gateway';
import { PrismaService } from '../../../../prisma/prisma.service';
import { TVAService } from '../../../../common/services/tva.service';
import { NotificationsService } from '../../../operations/notifications/notifications.service';
import { EmailService } from '../../../platform/email/email.service';
import { NotificationType, Prisma } from '@prisma/client';
import { AccessChangeMessage, EntitlementLike, describeAccessChange, escapeHtml, frontendBaseUrl, functionLabels, toLike } from './sales-crm-access-messages';
import { fromZonedTime } from 'date-fns-tz';
import { crmDisplayName } from '../common/sales-crm-person';
import {
  ADMIN_ONLY_ACTIONS,
  DASHBOARD_ROLE_ACTIONS,
  SALES_CRM_SCOPE_LEVELS,
  SalesCrmScope,
  isSalesCrmAction,
  isSalesCrmFunction,
} from './sales-crm-access.constants';
import {
  EntitlementProfileInput,
  EntitlementUserInput,
  SalesCrmEntitlement,
  evaluateSalesCrmEntitlement,
} from './sales-crm-entitlement';

const PROFILE_INCLUDE = {
  functions: { select: { function: true } },
  scopeDepartments: { select: { departmentId: true } },
  scopeTeams: { select: { teamId: true } },
  actionOverrides: { select: { action: true, effect: true } },
} as const;

const ADMIN_ROLES = ['ADMIN', 'SUPER_ADMIN'];

export interface SalesCrmAccessUpdateInput {
  mode: 'DERIVED' | 'GRANT' | 'DENY';
  functions?: string[];
  startsAt?: string | null;
  expiresAt?: string | null;
  scopeLevel?: string | null;
  scopeDepartmentIds?: string[];
  scopeTeamIds?: string[];
  actionOverrides?: Array<{ action: string; effect: string }>;
  reason?: string | null;
  expectedVersion?: number | null;
}

export interface SalesCrmApplyOptions {
  /** false: the caller sends its own message (Create User's welcome email). */
  notify?: boolean;
  auditAction?: string;
  requestId?: string | null;
}

export interface CleanConfig {
  mode: 'DERIVED' | 'GRANT' | 'DENY';
  functions: string[];
  scopeLevel: SalesCrmScope | null;
  scopeDepartmentIds: string[];
  scopeTeamIds: string[];
  actionOverrides: Array<{ action: string; effect: string }>;
  startsAt: Date | null;
  expiresAt: Date | null;
  reason: string | null;
}

/**
 * The one place Sales CRM access is calculated (Phase 0B). Guards, /auth/me,
 * the admin APIs and record scoping all read snapshot(); nothing else derives
 * CRM access from role or department on its own.
 */
@Injectable()
export class SalesCrmAuthorizationService {
  private readonly logger = new Logger(SalesCrmAuthorizationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly tva: TVAService,
    private readonly notifications: NotificationsService,
    private readonly email: EmailService,
    @Optional() private readonly gateway?: EventsGateway,
  ) {}

  now(): Date {
    return this.tva.now();
  }

  async snapshot(userOrId: string | { id: string }, now: Date = this.now(), db: Prisma.TransactionClient | PrismaService = this.prisma): Promise<SalesCrmEntitlement> {
    const userId = typeof userOrId === 'string' ? userOrId : userOrId?.id;
    let loaded: Awaited<ReturnType<SalesCrmAuthorizationService['load']>> = null;
    try {
      // Callers already holding row locks must reuse their transaction connection.
      loaded = userId ? await this.load(db, userId) : null;
    } catch (error: any) {
      // Membership (or anything else the answer depends on) could not be resolved: no access, never a guess.
      this.logger.error(`Sales CRM entitlement could not be resolved; denying (${error?.message ?? 'unknown error'})`);
    }
    if (!loaded) {
      return evaluateSalesCrmEntitlement(
        { id: userId ?? '', roleName: '', departmentId: null, isActive: false, departmentDefaultAccess: false, currentEmploymentPeriodId: null },
        null, { managedDepartmentIds: [], ledTeamIds: [] }, now,
      );
    }
    const entitlement = evaluateSalesCrmEntitlement(loaded.user, loaded.profile, loaded.ctx, now);
    if (loaded.user.roleName !== 'TEAM_LEAD' || !entitlement.hasWorkspaceAccess || !loaded.lead) return entitlement;
    try {
      return { ...entitlement, scope: { ...entitlement.scope, ...(await this.teamLeadPeople(db, userId, loaded.lead, entitlement.scope)) } };
    } catch (error: any) {
      // The team could not be read: the Team Lead keeps the plain scope and sees no one else's hidden details.
      this.logger.error(`Sales CRM team of a Team Lead could not be resolved (${error?.message ?? 'unknown error'})`);
      return entitlement;
    }
  }

  /**
   * The people under a Team Lead (owner, 23 Dec 2026: every Sales Team Lead, a new one too, sees the leads of their team in full).
   * A scope an Admin set by hand is followed exactly. Otherwise the team is the Teams they lead plus everyone whose reporting manager
   * names them; that field is a name, so it is not followed when two active people share it. Only more junior roles are ever included.
   */
  private async teamLeadPeople(db: any, userId: string, lead: { name: string; level: number }, scope: SalesCrmEntitlement['scope']): Promise<{ reportUserIds: string[]; leadTeamUserIds: string[] }> {
    const junior = { id: { not: userId }, isSystemAccount: false, role: { level: { gt: lead.level } } };
    const idsOf = async (where: any): Promise<string[]> => (await db.user.findMany({ where: { AND: [junior, where] }, select: { id: true } })).map((row: any) => row.id);
    if (scope.level === 'COMPANY') return { reportUserIds: [], leadTeamUserIds: await idsOf({}) };
    if (scope.level === 'DEPARTMENT') {
      const inScope = { in: scope.departmentIds };
      // As in SalesAccessService: an active member's CRM department decides, otherwise their Apex department.
      return {
        reportUserIds: [],
        leadTeamUserIds: scope.departmentIds.length ? await idsOf({ OR: [
          { salesCrmMember: { is: { state: 'ACTIVE', departmentId: inScope } } },
          { departmentId: inScope, NOT: { salesCrmMember: { is: { state: 'ACTIVE', departmentId: { not: null } } } } },
        ] }) : [],
      };
    }
    if (scope.level !== 'TEAM') return { reportUserIds: [], leadTeamUserIds: [] };
    const members = scope.teamIds.length ? await idsOf({ teamMemberships: { some: { teamId: { in: scope.teamIds }, team: { isActive: true } } } }) : [];
    const named = { equals: lead.name.trim(), mode: 'insensitive' as const };
    const reports = !scope.overridden && lead.name.trim() && (await db.user.count({ where: { isActive: true, name: named } })) === 1
      ? await idsOf({ reportingManager: named }) : [];
    return { reportUserIds: reports, leadTeamUserIds: [...new Set([...members, ...reports])] };
  }

  /**
   * Active people who can open Sales CRM right now. This is deliberately
   * evaluated with the same entitlement policy as the guard so pickers never
   * expose the wider Apex directory by accident.
   */
  /** The person's CRM display name (ACTIVE membership with a name set), or null: the caller then uses the Apex name. Presentation only. */
  async crmDisplayNameOf(userId: string): Promise<string | null> {
    if (!userId) return null;
    const row = await this.prisma.salesCrmMember.findUnique({ where: { userId }, select: { state: true, displayName: true } });
    const name = row?.state === 'ACTIVE' && typeof row.displayName === 'string' ? row.displayName.trim() : '';
    return name || null;
  }

  async workspaceUsers(userIds?: string[], limit = 1000): Promise<Array<{ id: string; name: string }>> {
    if (userIds && userIds.length === 0) return [];
    const now = this.now();
    const rows = await this.prisma.user.findMany({
      where: {
        ...(userIds ? { id: { in: userIds } } : {}),
        isSystemAccount: false,
      },
      select: {
        id: true,
        name: true,
        isActive: true,
        isSystemAccount: true,
        employmentState: true,
        accessEndsAt: true,
        departmentId: true,
        role: { select: { name: true } },
        department: { select: { salesCrmDefaultAccess: true } },
        employmentPeriods: { orderBy: { startDate: 'desc' }, take: 1, select: { id: true } },
        salesCrmAccessProfile: { include: PROFILE_INCLUDE },
        salesCrmMember: { select: { state: true, displayName: true, departmentId: true } },
      },
      orderBy: { name: 'asc' },
      take: Math.min(Math.max(limit, 1), 1000),
    });
    return rows.filter((row) => {
      const profile = row.salesCrmAccessProfile;
      return evaluateSalesCrmEntitlement({
        id: row.id,
        roleName: row.role?.name ?? '',
        departmentId: row.departmentId,
        isActive: row.isActive,
        isSystemAccount: row.isSystemAccount,
        employmentState: row.employmentState,
        accessEndsAt: row.accessEndsAt,
        departmentDefaultAccess: Boolean(row.department?.salesCrmDefaultAccess),
        currentEmploymentPeriodId: row.employmentPeriods[0]?.id ?? null,
        crmMember: row.salesCrmMember?.state === 'ACTIVE',
        crmDepartmentId: row.salesCrmMember?.state === 'ACTIVE' ? row.salesCrmMember.departmentId ?? null : null,
      }, profile ? {
        mode: profile.mode,
        startsAt: profile.startsAt,
        expiresAt: profile.expiresAt,
        scopeLevel: profile.scopeLevel,
        scopeDepartmentIds: profile.scopeDepartments.map((item) => item.departmentId),
        scopeTeamIds: profile.scopeTeams.map((item) => item.teamId),
        functions: profile.functions.map((item) => item.function),
        actionOverrides: profile.actionOverrides.map((item) => ({ action: item.action, effect: item.effect })),
        reason: profile.reason,
        endedAt: profile.endedAt,
        employmentPeriodId: profile.employmentPeriodId,
        version: profile.version,
      } : null, { managedDepartmentIds: [], ledTeamIds: [] }, now).hasWorkspaceAccess;
    }).map((row) => ({ id: row.id, name: row.salesCrmMember?.displayName || row.name }));
  }

  // ── Administration (ADMIN / SUPER_ADMIN only; enforced by the guard) ──────

  async adminView(targetUserId: string) {
    const loaded = await this.load(this.prisma, targetUserId);
    if (!loaded) throw new NotFoundException('User not found');
    const entitlement = evaluateSalesCrmEntitlement(loaded.user, loaded.profile, loaded.ctx, this.now());
    const latest = await this.prisma.salesCrmAccessAudit.findFirst({
      where: { userId: targetUserId }, orderBy: { createdAt: 'desc' }, select: { action: true, reason: true, createdAt: true, actorId: true },
    });
    return { entitlement, profile: loaded.profile, latestChange: latest };
  }

  async auditHistory(targetUserId: string, limit = 100) {
    const exists = await this.prisma.user.findUnique({ where: { id: targetUserId }, select: { id: true } });
    if (!exists) throw new NotFoundException('User not found');
    const rows = await this.prisma.salesCrmAccessAudit.findMany({
      where: { userId: targetUserId }, orderBy: { createdAt: 'desc' }, take: Math.min(Math.max(limit, 1), 500),
    });
    const actorIds = [...new Set(rows.map((r) => r.actorId).filter(Boolean) as string[])];
    const actors = actorIds.length ? await this.prisma.user.findMany({ where: { id: { in: actorIds } }, select: { id: true, name: true, salesCrmMember: { select: { displayName: true } } } }) : [];
    const actorName = new Map(actors.map((a) => [a.id, crmDisplayName(a) ?? a.name]));
    return rows.map((r) => ({ ...r, actorName: r.actorId ? actorName.get(r.actorId) ?? null : null }));
  }

  async update(actorId: string, targetUserId: string, input: SalesCrmAccessUpdateInput, options: SalesCrmApplyOptions = {}) {
    const clean = await this.validate(targetUserId, input);
    const now = this.now();
    const result = await this.prisma.$transaction(async (tx) => {
      this.assertVersionInput(input.expectedVersion);
      return this.applyInTx(tx, actorId, targetUserId, clean, now, { expectedVersion: input.expectedVersion, action: options.auditAction, requestId: options.requestId });
    });
    if (options.notify !== false) await this.notifyChange(targetUserId, result.before, result.after);
    await this.recordState(targetUserId, result.after).catch(() => {});
    return { entitlement: result.after, profile: result.profile };
  }

  /**
   * Writes an already-validated configuration inside the caller's transaction.
   * Shared by the admin API, Create User and Review Queue approval so all three
   * produce the same profile, version bump and audit row.
   */
  async applyInTx(
    tx: any,
    actorId: string,
    targetUserId: string,
    clean: CleanConfig,
    now: Date,
    meta: { expectedVersion?: number | null; action?: string; requestId?: string | null },
  ) {
    const before = await this.load(tx, targetUserId);
    if (!before) throw new NotFoundException('User not found');
    const beforeEntitlement = evaluateSalesCrmEntitlement(before.user, before.profile, before.ctx, now);
    const existing = await tx.salesCrmAccessProfile.findUnique({ where: { userId: targetUserId }, select: { id: true, version: true } });
    this.assertVersion(existing?.version ?? null, meta.expectedVersion);
    const data = {
      mode: clean.mode,
      startsAt: clean.startsAt,
      expiresAt: clean.expiresAt,
      scopeLevel: clean.scopeLevel,
      reason: clean.reason,
      endedAt: null,
      endedCause: null,
      endedById: null,
      employmentPeriodId: before.user.currentEmploymentPeriodId,
      updatedById: actorId,
    };
    let profileId: string;
    if (existing) {
      const updated = await tx.salesCrmAccessProfile.updateMany({
        where: { id: existing.id, version: existing.version },
        data: { ...data, version: { increment: 1 } },
      });
      if (updated.count !== 1) throw new ConflictException('This access was changed by someone else. Reload and try again.');
      profileId = existing.id;
      await tx.salesCrmAccessFunction.deleteMany({ where: { profileId } });
      await tx.salesCrmScopeDepartment.deleteMany({ where: { profileId } });
      await tx.salesCrmScopeTeam.deleteMany({ where: { profileId } });
      await tx.salesCrmActionOverride.deleteMany({ where: { profileId } });
    } else {
      try {
        const created = await tx.salesCrmAccessProfile.create({ data: { ...data, userId: targetUserId, createdById: actorId } });
        profileId = created.id;
      } catch (error: any) {
        if (error?.code === 'P2002') throw new ConflictException('This access was changed by someone else. Reload and try again.');
        throw error;
      }
    }
    if (clean.functions.length) await tx.salesCrmAccessFunction.createMany({ data: clean.functions.map((fn) => ({ profileId, function: fn as any })) });
    if (clean.scopeDepartmentIds.length) await tx.salesCrmScopeDepartment.createMany({ data: clean.scopeDepartmentIds.map((departmentId) => ({ profileId, departmentId })) });
    if (clean.scopeTeamIds.length) await tx.salesCrmScopeTeam.createMany({ data: clean.scopeTeamIds.map((teamId) => ({ profileId, teamId })) });
    if (clean.actionOverrides.length) await tx.salesCrmActionOverride.createMany({ data: clean.actionOverrides.map((o) => ({ profileId, action: o.action, effect: o.effect as any })) });

    const after = await this.load(tx, targetUserId);
    const afterEntitlement = evaluateSalesCrmEntitlement(after!.user, after!.profile, after!.ctx, now);
    await tx.salesCrmAccessAudit.create({
      data: {
        userId: targetUserId,
        actorId,
        action: meta.action ?? (existing ? 'PROFILE_UPDATED' : 'PROFILE_CREATED'),
        before: this.auditSnapshot(before.profile, beforeEntitlement),
        after: this.auditSnapshot(after!.profile, afterEntitlement),
        reason: clean.reason,
        requestId: meta.requestId ?? null,
      },
    });
    return { before: beforeEntitlement, after: afterEntitlement, profile: after!.profile };
  }

  async remove(actorId: string, targetUserId: string, reason: string | undefined, expectedVersion?: number | null, options: SalesCrmApplyOptions = {}) {
    const why = this.requireReason(reason, 'A reason is required to remove Sales CRM access settings');
    const now = this.now();
    const result = await this.prisma.$transaction((tx) => this.removeInTx(tx, actorId, targetUserId, why, now, { expectedVersion, requestId: options.requestId }));
    if (options.notify !== false) await this.notifyChange(targetUserId, result.before, result.after);
    await this.recordState(targetUserId, result.after).catch(() => {});
    return { entitlement: result.after };
  }

  async removeInTx(tx: any, actorId: string, targetUserId: string, why: string, now: Date, meta: { expectedVersion?: number | null; requestId?: string | null }) {
    const before = await this.load(tx, targetUserId);
    if (!before) throw new NotFoundException('User not found');
    const existing = await tx.salesCrmAccessProfile.findUnique({ where: { userId: targetUserId }, select: { id: true, version: true, endedAt: true } });
    if (!existing || existing.endedAt) throw new NotFoundException('This user has no explicit Sales CRM access settings');
    this.assertVersion(existing.version, meta.expectedVersion);
    const beforeEntitlement = evaluateSalesCrmEntitlement(before.user, before.profile, before.ctx, now);
    const updated = await tx.salesCrmAccessProfile.updateMany({
      where: { id: existing.id, version: existing.version },
      data: { endedAt: now, endedCause: 'MANUAL', endedById: actorId, updatedById: actorId, reason: why, version: { increment: 1 } },
    });
    if (updated.count !== 1) throw new ConflictException('This access was changed by someone else. Reload and try again.');
    const after = await this.load(tx, targetUserId);
    const afterEntitlement = evaluateSalesCrmEntitlement(after!.user, after!.profile, after!.ctx, now);
    await tx.salesCrmAccessAudit.create({
      data: {
        userId: targetUserId, actorId, action: 'PROFILE_REMOVED',
        before: this.auditSnapshot(before.profile, beforeEntitlement),
        after: this.auditSnapshot(after!.profile, afterEntitlement),
        reason: why,
        requestId: meta.requestId ?? null,
      },
    });
    return { before: beforeEntitlement, after: afterEntitlement };
  }

  /** The entitlement a configuration WOULD produce, without saving it. */
  async previewConfig(targetUserId: string, clean: CleanConfig | null, removal = false, now: Date = this.now()): Promise<SalesCrmEntitlement> {
    const loaded = await this.load(this.prisma, targetUserId);
    if (!loaded) throw new NotFoundException('User not found');
    const profile: EntitlementProfileInput | null = removal || !clean ? null : {
      mode: clean.mode,
      startsAt: clean.startsAt,
      expiresAt: clean.expiresAt,
      scopeLevel: clean.scopeLevel,
      scopeDepartmentIds: clean.scopeDepartmentIds,
      scopeTeamIds: clean.scopeTeamIds,
      functions: clean.functions,
      actionOverrides: clean.actionOverrides as any,
      reason: clean.reason,
      endedAt: null,
      employmentPeriodId: loaded.user.currentEmploymentPeriodId,
      version: (loaded.profile?.version ?? 0) + 1,
    };
    return evaluateSalesCrmEntitlement(loaded.user, profile, loaded.ctx, now);
  }

  /** Edit User: what the submitted form would produce, without saving. */
  async previewForUser(targetUserId: string, input: SalesCrmAccessUpdateInput | null, removal = false): Promise<SalesCrmEntitlement> {
    if (removal) return this.previewConfig(targetUserId, null, true);
    const clean = await this.validate(targetUserId, { ...(input as any), reason: (input as any)?.reason || 'preview' });
    return this.previewConfig(targetUserId, clean);
  }

  /** Create User: what the form would produce for a person not yet saved. */
  async previewForNewUser(roleId: string, departmentId: string | null, input: SalesCrmAccessUpdateInput | null): Promise<SalesCrmEntitlement> {
    const role = typeof roleId === 'string' && roleId ? await this.prisma.role.findUnique({ where: { id: roleId }, select: { name: true } }) : null;
    if (!role) throw new BadRequestException('Choose a valid role first');
    const dept = departmentId ? await this.prisma.department.findUnique({ where: { id: departmentId }, select: { salesCrmDefaultAccess: true } }) : null;
    if (departmentId && !dept) throw new BadRequestException('Department not found');
    const now = this.now();
    const clean = input && !ADMIN_ROLES.includes(role.name)
      ? await this.validateConfig(role.name, { ...input, reason: input.reason || 'preview' })
      : null;
    const profile: EntitlementProfileInput | null = clean ? {
      mode: clean.mode, startsAt: clean.startsAt, expiresAt: clean.expiresAt, scopeLevel: clean.scopeLevel,
      scopeDepartmentIds: clean.scopeDepartmentIds, scopeTeamIds: clean.scopeTeamIds, functions: clean.functions,
      actionOverrides: clean.actionOverrides as any, reason: clean.reason, endedAt: null, employmentPeriodId: 'new', version: 1,
    } : null;
    return evaluateSalesCrmEntitlement(
      // Membership is managed separately, so the form's preview shows the access as configured.
      { id: 'new', roleName: role.name, departmentId, isActive: true, departmentDefaultAccess: Boolean(dept?.salesCrmDefaultAccess), currentEmploymentPeriodId: 'new', crmMember: true },
      profile, { managedDepartmentIds: [], ledTeamIds: [] }, now,
    );
  }

  // ── Internals ──────────────────────────────────────────────────────────────

  async load(db: any, userId: string): Promise<{ user: EntitlementUserInput; profile: EntitlementProfileInput | null; ctx: { managedDepartmentIds: string[]; ledTeamIds: string[] }; lead?: { name: string; level: number } } | null> {
    const row = await db.user.findUnique({
      where: { id: userId },
      select: {
        id: true, name: true, isActive: true, isSystemAccount: true, employmentState: true, accessEndsAt: true, departmentId: true,
        role: { select: { name: true, level: true } },
        department: { select: { salesCrmDefaultAccess: true } },
        salesCrmAccessProfile: { include: PROFILE_INCLUDE },
        salesCrmMember: { select: { state: true, departmentId: true } },
      },
    });
    if (!row) return null;
    const roleName = row.role?.name ?? '';
    const [period, managed, led] = await Promise.all([
      db.employmentPeriod.findFirst({ where: { userId }, orderBy: { startDate: 'desc' }, select: { id: true } }),
      roleName === 'MANAGER' ? db.managerDeptAccess.findMany({ where: { managerId: userId }, select: { departmentId: true } }) : Promise.resolve([]),
      roleName === 'TEAM_LEAD' ? db.team.findMany({ where: { teamLeadId: userId, isActive: true }, select: { id: true } }) : Promise.resolve([]),
    ]);
    const p = row.salesCrmAccessProfile;
    return {
      user: {
        id: row.id,
        roleName,
        departmentId: row.departmentId,
        isActive: row.isActive,
        isSystemAccount: row.isSystemAccount,
        employmentState: row.employmentState,
        accessEndsAt: row.accessEndsAt,
        departmentDefaultAccess: Boolean(row.department?.salesCrmDefaultAccess),
        currentEmploymentPeriodId: period?.id ?? null,
        crmMember: row.salesCrmMember?.state === 'ACTIVE',
        crmDepartmentId: row.salesCrmMember?.state === 'ACTIVE' ? row.salesCrmMember.departmentId ?? null : null,
      },
      profile: p ? {
        mode: p.mode,
        startsAt: p.startsAt,
        expiresAt: p.expiresAt,
        scopeLevel: p.scopeLevel,
        scopeDepartmentIds: p.scopeDepartments.map((d: any) => d.departmentId),
        scopeTeamIds: p.scopeTeams.map((t: any) => t.teamId),
        functions: p.functions.map((f: any) => f.function),
        actionOverrides: p.actionOverrides.map((o: any) => ({ action: o.action, effect: o.effect })),
        reason: p.reason,
        endedAt: p.endedAt,
        employmentPeriodId: p.employmentPeriodId,
        version: p.version,
      } : null,
      ctx: { managedDepartmentIds: managed.map((m: any) => m.departmentId), ledTeamIds: led.map((t: any) => t.id) },
      ...(roleName === 'TEAM_LEAD' && typeof row.role?.level === 'number' ? { lead: { name: row.name ?? '', level: row.role.level } } : {}),
    };
  }

  private async validate(targetUserId: string, input: SalesCrmAccessUpdateInput) {
    const target = await this.prisma.user.findUnique({ where: { id: targetUserId }, select: { id: true, isSystemAccount: true, role: { select: { name: true } } } });
    if (!target) throw new NotFoundException('User not found');
    if (target.isSystemAccount) throw new BadRequestException('System accounts cannot receive Sales CRM access');
    return this.validateConfig(target.role?.name ?? '', input);
  }

  /**
   * The access a new account will have once it is active. A person scheduled
   * to join is inactive today, but the welcome email still has to say what
   * CRM access starts with the account.
   */
  async prospectiveEntitlement(userId: string, now: Date = this.now()): Promise<SalesCrmEntitlement | null> {
    const loaded = await this.load(this.prisma, userId);
    if (!loaded) return null;
    return evaluateSalesCrmEntitlement({ ...loaded.user, isActive: true }, loaded.profile, loaded.ctx, now);
  }

  /** Create User: validates the CRM section against the role being assigned. */
  async validateForRole(roleId: string, input: SalesCrmAccessUpdateInput): Promise<CleanConfig> {
    const role = typeof roleId === 'string' && roleId ? await this.prisma.role.findUnique({ where: { id: roleId }, select: { name: true } }) : null;
    if (!role) throw new BadRequestException('Choose a valid role before setting Sales CRM access');
    return this.validateConfig(role.name, input);
  }

  /**
   * A brand-new account: tells the person about CRM access in-app and records
   * the baseline so the reconciler never repeats it. The email part is the
   * welcome invitation's job when the person still has to set a password.
   */
  async announceNewUser(userId: string): Promise<SalesCrmEntitlement> {
    const after = await this.snapshot(userId);
    const none: EntitlementLike = { hasWorkspaceAccess: false, status: 'NOT_GRANTED', accessSource: 'NONE', startsAt: null, functionsKey: '', scopeKey: '', functions: [] };
    const change = describeAccessChange(none, toLike(after));
    if (change) await this.sendAccessMessage(userId, change, after);
    await this.recordState(userId, after).catch(() => {});
    return after;
  }

  /**
   * Validates a configuration for a person with the given Apex role. Used
   * before Create User writes anything, so an invalid CRM section never leaves
   * a half-created account behind.
   */
  async validateConfig(targetRoleName: string, input: SalesCrmAccessUpdateInput): Promise<CleanConfig> {
    if (!input || !['DERIVED', 'GRANT', 'DENY'].includes(input.mode)) throw new BadRequestException('mode must be DERIVED, GRANT or DENY');
    if (ADMIN_ROLES.includes(targetRoleName)) {
      throw new BadRequestException('Admins and Super Admins always have full Sales CRM access; it cannot be changed here');
    }
    const functions = [...new Set(input.functions ?? [])];
    const badFn = functions.find((fn) => !isSalesCrmFunction(fn));
    if (badFn) throw new BadRequestException(`Unknown Sales CRM function: ${String(badFn)}`);
    if (input.mode === 'DENY' && functions.length) throw new BadRequestException('A denial cannot carry functions');

    const scopeLevel = input.scopeLevel ?? null;
    if (scopeLevel !== null && !(SALES_CRM_SCOPE_LEVELS as readonly string[]).includes(scopeLevel)) throw new BadRequestException('Unknown scope level');
    const scopeDepartmentIds = [...new Set(input.scopeDepartmentIds ?? [])];
    const scopeTeamIds = [...new Set(input.scopeTeamIds ?? [])];
    if (scopeLevel !== 'DEPARTMENT' && scopeDepartmentIds.length) throw new BadRequestException('Departments can only be set with DEPARTMENT scope');
    if (scopeLevel !== 'TEAM' && scopeTeamIds.length) throw new BadRequestException('Teams can only be set with TEAM scope');
    if (scopeLevel === 'DEPARTMENT' && !scopeDepartmentIds.length) throw new BadRequestException('Choose at least one department for DEPARTMENT scope');
    if (scopeLevel === 'TEAM' && !scopeTeamIds.length) throw new BadRequestException('Choose at least one team for TEAM scope');
    if (scopeDepartmentIds.length) {
      const found = await this.prisma.department.count({ where: { id: { in: scopeDepartmentIds } } });
      if (found !== scopeDepartmentIds.length) throw new BadRequestException('One or more scope departments do not exist');
    }
    if (scopeTeamIds.length) {
      const found = await this.prisma.team.count({ where: { id: { in: scopeTeamIds }, isActive: true } });
      if (found !== scopeTeamIds.length) throw new BadRequestException('One or more scope teams do not exist or are inactive');
    }
    if (input.mode === 'DENY' && scopeLevel) throw new BadRequestException('A denial cannot carry a scope override');

    const overrides = input.actionOverrides ?? [];
    const seen = new Set<string>();
    for (const o of overrides) {
      if (!isSalesCrmAction(o?.action)) throw new BadRequestException(`Unknown Sales CRM action: ${String(o?.action)}`);
      if (o.effect !== 'ALLOW' && o.effect !== 'DENY') throw new BadRequestException('Override effect must be ALLOW or DENY');
      if (o.effect === 'ALLOW' && ADMIN_ONLY_ACTIONS.includes(o.action)) throw new BadRequestException(`${o.action} is reserved for Admin and Super Admin`);
      if (o.effect === 'ALLOW' && DASHBOARD_ROLE_ACTIONS[o.action]) throw new BadRequestException(`${o.action} comes from the person's role and cannot be granted by an override`);
      if (o.action === 'crm.workspace.open') throw new BadRequestException('Workspace access is set by mode, not by an action override');
      if (seen.has(o.action)) throw new BadRequestException(`Duplicate override for ${o.action}`);
      seen.add(o.action);
    }
    if (input.mode === 'DENY' && overrides.length) throw new BadRequestException('A denial cannot carry action overrides');

    const startsAt = this.parseBoundary(input.startsAt, 'start');
    const expiresAt = this.parseBoundary(input.expiresAt, 'end');
    if (startsAt && expiresAt && expiresAt.getTime() <= startsAt.getTime()) throw new BadRequestException('Expiry must be after the start date');
    if (input.mode === 'DERIVED' && (startsAt || expiresAt)) throw new BadRequestException('Dates apply to an explicit grant or denial');

    const explicitOverride = input.mode !== 'DERIVED' || scopeLevel !== null || overrides.length > 0;
    const reason = explicitOverride
      ? this.requireReason(input.reason, 'A reason is required for an explicit grant, denial or override')
      : (input.reason?.trim() || null);
    return {
      mode: input.mode as CleanConfig['mode'],
      functions,
      scopeLevel: scopeLevel as SalesCrmScope | null,
      scopeDepartmentIds,
      scopeTeamIds,
      actionOverrides: overrides.map((o) => ({ action: o.action, effect: o.effect })),
      startsAt,
      expiresAt,
      reason,
    };
  }

  /**
   * Date-only input (YYYY-MM-DD) is a company-calendar day: a start begins at
   * 00:00 company time, an expiry ends at the following 00:00 company time.
   * Full ISO timestamps are taken as given.
   */
  parseBoundary(value: string | null | undefined, edge: 'start' | 'end'): Date | null {
    if (value === null || value === undefined || value === '') return null;
    if (typeof value !== 'string') throw new BadRequestException('Dates must be strings');
    const tz = this.tva.companyTimezone();
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      const start = fromZonedTime(`${value}T00:00:00`, tz);
      if (Number.isNaN(start.getTime())) throw new BadRequestException(`Invalid date: ${value}`);
      return edge === 'start' ? start : new Date(fromZonedTime(`${value}T00:00:00`, tz).getTime() + 24 * 60 * 60 * 1000);
    }
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) throw new BadRequestException(`Invalid date: ${value}`);
    return parsed;
  }

  private assertVersionInput(expected: unknown) {
    if (expected === undefined || expected === null) return;
    if (!Number.isInteger(expected)) throw new BadRequestException('expectedVersion must be an integer');
  }

  private assertVersion(current: number | null, expected: number | null | undefined) {
    if (expected === undefined) return;
    if ((current ?? null) !== (expected ?? null)) throw new ConflictException('This access was changed by someone else. Reload and try again.');
  }

  requireReason(reason: string | null | undefined, message: string): string {
    const text = typeof reason === 'string' ? reason.trim() : '';
    if (text.length < 3) throw new BadRequestException(message);
    return text.slice(0, 1000);
  }

  auditSnapshot(profile: EntitlementProfileInput | null, entitlement: SalesCrmEntitlement): any {
    return {
      profile: profile ? {
        ...profile,
        startsAt: profile.startsAt?.toISOString() ?? null,
        expiresAt: profile.expiresAt?.toISOString() ?? null,
        endedAt: profile.endedAt?.toISOString() ?? null,
      } : null,
      entitlement: {
        hasWorkspaceAccess: entitlement.hasWorkspaceAccess,
        status: entitlement.status,
        accessSource: entitlement.accessSource,
        functions: entitlement.functions,
        scope: entitlement.scope,
      },
    };
  }

  /** Notification + email after the change is committed. Never rolls it back. */
  async notifyChange(userId: string, before: SalesCrmEntitlement, after: SalesCrmEntitlement) {
    const change = describeAccessChange(toLike(before), toLike(after));
    if (!change) return null;
    await this.sendAccessMessage(userId, change, after);
    return change;
  }

  async sendAccessMessage(userId: string, change: AccessChangeMessage, after: Pick<SalesCrmEntitlement, 'functions'>) {
    try {
      await this.deliverAccessMessage(userId, change, after);
    } finally {
      // WP-20: tell the user's open tabs to refresh their entitlement (payload { v: 1 }). Best effort.
      try { this.gateway?.emitSalesCrmAccessChanged(userId); }
      catch (error: any) { this.logger.warn(`Sales CRM access-changed emit failed: ${error?.message ?? error}`); }
    }
  }

  private async deliverAccessMessage(userId: string, change: AccessChangeMessage, after: Pick<SalesCrmEntitlement, 'functions'>) {
    try {
      await this.notifications.create(userId, change.title, change.message, change.type as NotificationType, '/sales-crm', userId, 'SalesCrmAccess');
    } catch (error: any) {
      this.logger.warn(`Sales CRM access notification failed: ${error?.message}`);
    }
    if (!change.email) return;
    try {
      const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { email: true, name: true, passwordSetupRequired: true } });
      // Someone who has not set a password yet hears about CRM in the welcome email.
      if (!user?.email || user.passwordSetupRequired) return;
      const base = frontendBaseUrl();
      const fnList = functionLabels(after.functions) || 'none yet';
      const link = base ? `<p><a href="${escapeHtml(base)}/sales-crm">Open Sales CRM</a></p>` : '';
      const gained = change.kind === 'GAINED';
      const intro = gained
        ? '<p>You have been given access to the <strong>Sales CRM</strong> workspace in Apex OS. Sign in with your existing Apex OS account and choose Sales CRM from the workspace menu.</p>'
        : '<p>Your <strong>Sales CRM</strong> functions in Apex OS have been updated. Sign in with your existing Apex OS account to see the change.</p>';
      const html = `<p>Hi ${escapeHtml(user.name)},</p>${intro}<p>Functions: ${escapeHtml(fnList)}</p>${link}`;
      const subject = gained ? 'You now have Sales CRM access in Apex OS' : 'Your Sales CRM functions were updated';
      const sent = await this.email.sendEmail(user.email, subject, html);
      if (!sent) this.logger.warn('Sales CRM access email was not delivered (provider unavailable or refused).');
    } catch (error: any) {
      this.logger.warn(`Sales CRM access email failed: ${error?.message}`);
    }
  }

  /** Remember what the person was last told, so the reconciler never repeats it. */
  async recordState(userId: string, e: SalesCrmEntitlement, extra: { expiryWarnedFor?: Date | null; scheduleNoticedFor?: Date | null } = {}) {
    const like = toLike(e);
    const data = {
      hasAccess: like.hasWorkspaceAccess,
      status: like.status,
      accessSource: like.accessSource,
      functionsKey: like.functionsKey,
      scopeKey: like.scopeKey,
      ...(e.status === 'SCHEDULED' && e.startsAt ? { scheduleNoticedFor: new Date(e.startsAt) } : {}),
      ...extra,
    };
    await this.prisma.salesCrmAccessState.upsert({ where: { userId }, create: { userId, ...data }, update: data });
  }
}
