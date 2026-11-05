import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../prisma/prisma.service';
import { SalesCrmAuthorizationService } from '../access/sales-crm-authorization.service';
import { SalesCrmEntitlement } from '../access/sales-crm-entitlement';
import { SALES_CRM_ERROR } from '../common/sales-crm-errors';

/** What a person must be able to do in Sales CRM before a lead can be handed to them (D10-4). */
export const LEAD_OWNER_REQUIRED_ACTIONS = ['leads.view', 'leads.update'] as const;

export interface EligibleLeadOwner {
  id: string;
  name: string;
}

const SNAPSHOT_BATCH = 10;

/**
 * One definition of "may own a lead", used by the owner picker and by every
 * route that assigns an owner, so the picker is never the security boundary.
 *
 * Eligible means: an active, non-system Apex account whose Sales CRM
 * entitlement is evaluated right now (explicit grants, denials, schedules and
 * expiry included, never role or department alone) as ACTIVE workspace access
 * holding both `leads.view` and `leads.update`.
 */
@Injectable()
export class LeadOwnerEligibilityService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly authz: SalesCrmAuthorizationService,
  ) {}

  private qualifies(entitlement: SalesCrmEntitlement): boolean {
    return entitlement.hasWorkspaceAccess
      && entitlement.status === 'ACTIVE'
      && LEAD_OWNER_REQUIRED_ACTIONS.every((action) => entitlement.actions.includes(action));
  }

  /** Re-evaluated on every call; nothing is cached, so a revoked person is refused at once. */
  async isEligible(userId: string): Promise<boolean> {
    if (!userId) return false;
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { id: true, isActive: true, isSystemAccount: true } });
    if (!user || !user.isActive || user.isSystemAccount) return false;
    return this.qualifies(await this.authz.snapshot(user.id));
  }

  /** 400 SALES_CRM_OWNER_NOT_ELIGIBLE unless the target may own leads right now. */
  async assertEligible(userId: string, label: string): Promise<void> {
    if (!(await this.isEligible(userId))) {
      throw new BadRequestException({
        code: SALES_CRM_ERROR.OWNER_NOT_ELIGIBLE,
        message: `${label} must be an active user with Sales CRM access to view and update leads`,
      });
    }
  }

  /** id and name only, ordered by name then id. */
  async listEligible(): Promise<EligibleLeadOwner[]> {
    const candidates = await this.prisma.user.findMany({
      where: { isActive: true, isSystemAccount: false },
      select: { id: true, name: true },
    });
    const eligible: EligibleLeadOwner[] = [];
    for (let i = 0; i < candidates.length; i += SNAPSHOT_BATCH) {
      const batch = candidates.slice(i, i + SNAPSHOT_BATCH);
      const results = await Promise.all(batch.map(async (candidate) => (this.qualifies(await this.authz.snapshot(candidate.id)) ? candidate : null)));
      for (const candidate of results) if (candidate) eligible.push({ id: candidate.id, name: candidate.name });
    }
    return eligible.sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()) || a.name.localeCompare(b.name) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  }
}
