import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException, OnApplicationBootstrap } from '@nestjs/common';
import { PrismaService } from '../../../../prisma/prisma.service';
import { TVAService } from '../../../../common/services/tva.service';
import { requireSalesCrmReason } from './sales-crm-reason';

const ADMIN_ROLES = ['ADMIN', 'SUPER_ADMIN'];

export interface SalesCrmMembershipInput {
  /** CRM-only presentation. Never changes the Apex name. `null` clears it; `undefined` leaves it as it is. */
  displayName?: string | null;
  /** CRM-only department / scope. Never changes the Apex department. */
  departmentId?: string | null;
  /** Display-only label. It can never grant authority; entitlement does not read it. */
  roleLabel?: string | null;
  reason?: string;
}

const MAX_TEXT = 200;

const clean = (value: unknown): string | null | undefined => {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== 'string') throw new BadRequestException('Membership text fields must be strings');
  const text = value.trim().replace(/\s+/g, ' ');
  if (text.length > MAX_TEXT) throw new BadRequestException(`Membership text fields are limited to ${MAX_TEXT} characters`);
  return text || null;
};

/**
 * The Sales CRM membership allowlist. Every change is one transaction that also writes the access audit row, is idempotent
 * (a repeat that changes nothing writes nothing), never touches the user's global role, department, name or password, and
 * never sends a message. The last active CRM administrator cannot be removed.
 */
@Injectable()
export class SalesCrmMembershipService implements OnApplicationBootstrap {
  private readonly logger = new Logger(SalesCrmMembershipService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly tva: TVAService,
  ) {}

  /**
   * Readiness: how many ACTIVE members can administer Sales CRM (an active, non-system ADMIN or SUPER_ADMIN account). Zero means
   * nobody can open CRM administration; entitlement stays fail-closed until reconciliation adds members.
   */
  async readiness() {
    const [activeMembers, activeAdministrators] = await Promise.all([
      this.prisma.salesCrmMember.count({ where: { state: 'ACTIVE' } }),
      this.prisma.salesCrmMember.count({ where: { state: 'ACTIVE', user: { isActive: true, isSystemAccount: false, role: { name: { in: ADMIN_ROLES } } } } }),
    ]);
    return { activeMembers, activeAdministrators, ready: activeAdministrators > 0 };
  }

  /** Never blocks startup and never writes: it only makes an empty CRM allowlist loud instead of silent. */
  async onApplicationBootstrap() {
    try {
      const status = await this.readiness();
      if (!status.ready) {
        this.logger.error('Sales CRM has NO active administrator member: CRM access (including administration) is closed for everyone until the membership reconciliation is run.');
      }
    } catch (error: any) {
      this.logger.error(`Sales CRM membership readiness could not be checked (${error?.message ?? 'unknown error'}); entitlement remains fail-closed.`);
    }
  }

  async list(state?: string) {
    const rows = await this.prisma.salesCrmMember.findMany({
      where: state === 'ACTIVE' || state === 'REMOVED' ? { state } : {},
      orderBy: { createdAt: 'asc' },
      select: {
        userId: true, state: true, displayName: true, departmentId: true, roleLabel: true, reason: true,
        activatedAt: true, removedAt: true, removalReason: true, updatedAt: true,
        department: { select: { name: true } },
        user: { select: { name: true, email: true, isActive: true, role: { select: { name: true } } } },
      },
    });
    return rows.map((row) => ({
      userId: row.userId, state: row.state, displayName: row.displayName, departmentId: row.departmentId,
      departmentName: row.department?.name ?? null, roleLabel: row.roleLabel, reason: row.reason,
      activatedAt: row.activatedAt, removedAt: row.removedAt, removalReason: row.removalReason, updatedAt: row.updatedAt,
      apexName: row.user.name, email: row.user.email.toLowerCase(), apexActive: row.user.isActive, apexRole: row.user.role?.name ?? null,
    }));
  }

  async upsert(actorId: string, userId: string, input: SalesCrmMembershipInput) {
    const reason = requireSalesCrmReason(input?.reason, 'A reason is required to add or change a Sales CRM member');
    const displayName = clean(input?.displayName);
    const roleLabel = clean(input?.roleLabel);
    const departmentId = input?.departmentId === undefined ? undefined : (clean(input.departmentId) as string | null);
    return this.prisma.$transaction(async (tx) => {
      const target = await tx.user.findUnique({ where: { id: userId }, select: { id: true, isActive: true, isSystemAccount: true } });
      if (!target) throw new NotFoundException('User not found');
      if (target.isSystemAccount) throw new BadRequestException('System accounts cannot be Sales CRM members');
      if (!target.isActive) throw new BadRequestException('Only active Apex accounts can be Sales CRM members');
      if (departmentId) {
        const department = await tx.department.findUnique({ where: { id: departmentId }, select: { id: true } });
        if (!department) throw new BadRequestException('Department not found');
      }
      const existing = await tx.salesCrmMember.findUnique({ where: { userId } });
      const next = {
        displayName: displayName === undefined ? existing?.displayName ?? null : displayName,
        departmentId: departmentId === undefined ? existing?.departmentId ?? null : departmentId,
        roleLabel: roleLabel === undefined ? existing?.roleLabel ?? null : roleLabel,
      };
      const unchanged = existing && existing.state === 'ACTIVE'
        && existing.displayName === next.displayName && existing.departmentId === next.departmentId && existing.roleLabel === next.roleLabel;
      if (unchanged) return { changed: false, member: this.view(existing) };

      const now = this.tva.now();
      const reactivating = existing?.state === 'REMOVED';
      const saved = existing
        ? await tx.salesCrmMember.update({
          where: { userId },
          data: { ...next, state: 'ACTIVE', reason, updatedById: actorId, ...(reactivating ? { activatedAt: now, removedAt: null, removalReason: null } : {}) },
        })
        : await tx.salesCrmMember.create({ data: { userId, ...next, state: 'ACTIVE', reason, activatedAt: now, createdById: actorId, updatedById: actorId } });
      await tx.salesCrmAccessAudit.create({
        data: {
          userId, actorId, reason,
          action: !existing ? 'MEMBER_ADDED' : reactivating ? 'MEMBER_REACTIVATED' : 'MEMBER_UPDATED',
          before: existing ? this.view(existing) as any : null,
          after: this.view(saved) as any,
        },
      });
      return { changed: true, member: this.view(saved) };
    });
  }

  async remove(actorId: string, userId: string, reason: string | undefined) {
    const why = requireSalesCrmReason(reason, 'A reason is required to remove a Sales CRM member');
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.salesCrmMember.findUnique({ where: { userId }, include: { user: { select: { role: { select: { name: true } } } } } });
      if (!existing) throw new NotFoundException('That person is not a Sales CRM member');
      if (existing.state === 'REMOVED') return { changed: false, member: this.view(existing) };

      if (ADMIN_ROLES.includes(existing.user.role?.name ?? '')) {
        const otherAdmins = await tx.salesCrmMember.count({
          where: { state: 'ACTIVE', userId: { not: userId }, user: { isActive: true, isSystemAccount: false, role: { name: { in: ADMIN_ROLES } } } },
        });
        if (otherAdmins === 0) {
          throw new ConflictException('This is the last active Sales CRM administrator. Add another active administrator member first.');
        }
      }
      const saved = await tx.salesCrmMember.update({
        where: { userId },
        data: { state: 'REMOVED', removedAt: this.tva.now(), removalReason: why, updatedById: actorId },
      });
      await tx.salesCrmAccessAudit.create({
        data: { userId, actorId, action: 'MEMBER_REMOVED', before: this.view(existing) as any, after: this.view(saved) as any, reason: why },
      });
      return { changed: true, member: this.view(saved) };
    });
  }

  /** Safe projection: no credentials, hashes or contact details. */
  private view(row: { userId: string; state: string; displayName: string | null; departmentId: string | null; roleLabel: string | null; activatedAt: Date; removedAt: Date | null; removalReason: string | null }) {
    return {
      userId: row.userId, state: row.state, displayName: row.displayName, departmentId: row.departmentId, roleLabel: row.roleLabel,
      activatedAt: row.activatedAt, removedAt: row.removedAt, removalReason: row.removalReason,
    };
  }
}
