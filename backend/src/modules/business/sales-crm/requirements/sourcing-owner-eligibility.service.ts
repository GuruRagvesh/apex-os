import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../prisma/prisma.service';
import { CRM_ACTIVE_MEMBER_WHERE } from '../access/sales-crm-access.constants';
import { SalesCrmAuthorizationService } from '../access/sales-crm-authorization.service';
import { SalesCrmEntitlement } from '../access/sales-crm-entitlement';
import { SALES_CRM_ERROR } from '../common/sales-crm-errors';

/** What a person must be able to do in Sales CRM before a requirement can be handed to them for sourcing. */
export const SOURCING_OWNER_REQUIRED_ACTION = 'sourcing.work';
export const SOURCING_OWNER_DEFAULT_LIMIT = 25;
export const SOURCING_OWNER_MAX_LIMIT = 50;

export interface EligibleSourcingOwner {
  id: string;
  name: string;
  department: string | null;
}

const SNAPSHOT_BATCH = 10;

/**
 * One definition of "may be the sourcing / fulfilment owner", used by the picker and by every write that sets a sourcing
 * lead, so the picker is never the security boundary.
 *
 * Eligible means: an active, non-system Apex account whose Sales CRM entitlement is evaluated right now by the entitlement
 * service (explicit grants and denials, schedules, expiry and department defaults included, never role or department names
 * on their own) as ACTIVE workspace access holding `sourcing.work`.
 */
@Injectable()
export class SourcingOwnerEligibilityService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly authz: SalesCrmAuthorizationService,
  ) {}

  private qualifies(entitlement: SalesCrmEntitlement): boolean {
    return entitlement.hasWorkspaceAccess && entitlement.status === 'ACTIVE' && entitlement.actions.includes(SOURCING_OWNER_REQUIRED_ACTION);
  }

  /** Re-evaluated on every call; nothing is cached, so a revoked person is refused at once. */
  async isEligible(userId: string): Promise<boolean> {
    if (!userId) return false;
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { id: true, isActive: true, isSystemAccount: true } });
    if (!user || !user.isActive || user.isSystemAccount) return false;
    return this.qualifies(await this.authz.snapshot(user.id));
  }

  /** 400 SALES_CRM_SOURCING_OWNER_NOT_ELIGIBLE unless the target may do sourcing work right now. */
  async assertEligible(userId: string, label: string): Promise<void> {
    if (!(await this.isEligible(userId))) {
      throw new BadRequestException({
        code: SALES_CRM_ERROR.SOURCING_OWNER_NOT_ELIGIBLE,
        message: `${label} must be an active user with Sales CRM access to do sourcing work`,
      });
    }
  }

  /**
   * id, name and department label only, ordered by name then id. Bounded: at most `limit` people are returned and the scan
   * stops as soon as they are found. `search` matches the name, case-insensitively.
   */
  async listEligible(options: { search?: string; limit?: number } = {}): Promise<EligibleSourcingOwner[]> {
    const limit = Math.min(Math.max(Math.trunc(options.limit ?? SOURCING_OWNER_DEFAULT_LIMIT) || SOURCING_OWNER_DEFAULT_LIMIT, 1), SOURCING_OWNER_MAX_LIMIT);
    const search = options.search?.trim();
    const candidates = await this.prisma.user.findMany({
      where: { isActive: true, isSystemAccount: false, ...CRM_ACTIVE_MEMBER_WHERE, ...(search ? { name: { contains: search, mode: 'insensitive' as const } } : {}) },
      select: { id: true, name: true, department: { select: { name: true } }, salesCrmMember: { select: { displayName: true, department: { select: { name: true } } } } },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
    });
    const eligible: EligibleSourcingOwner[] = [];
    for (let i = 0; i < candidates.length && eligible.length < limit; i += SNAPSHOT_BATCH) {
      const batch = candidates.slice(i, i + SNAPSHOT_BATCH);
      const results = await Promise.all(batch.map(async (candidate) => (this.qualifies(await this.authz.snapshot(candidate.id)) ? candidate : null)));
      for (const candidate of results) if (candidate && eligible.length < limit) eligible.push({ id: candidate.id, name: candidate.salesCrmMember?.displayName || candidate.name, department: candidate.salesCrmMember?.department?.name ?? candidate.department?.name ?? null });
    }
    return eligible;
  }
}
