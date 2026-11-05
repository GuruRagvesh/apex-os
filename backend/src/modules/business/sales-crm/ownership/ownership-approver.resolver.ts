import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../prisma/prisma.service';
import { SalesCrmAuthorizationService } from '../access/sales-crm-authorization.service';
import { SALES_CRM_ERROR } from '../common/sales-crm-errors';

export const OWNERSHIP_APPROVE_ACTION = 'leads.owner.approve';

export interface ResolvedApprover {
  departmentId: string;
  approverId: string;
}

/**
 * Chooses who must approve an ownership transfer (D11-5).
 *
 * Separation of duties: the requester/current owner and the proposed owner are never
 * candidates, whatever their role, so nobody approves their own transfer.
 *
 * Source rule: the first active MANAGER of each affected department, oldest
 * account first. Apex adds the entitlement check the source did not need: that
 * manager must currently hold Sales CRM workspace access and the
 * `leads.owner.approve` action, otherwise the next manager (oldest first, then
 * by id so ties are deterministic) is tried. When a department has nobody
 * eligible the whole request is refused with 400 before anything is written.
 */
@Injectable()
export class OwnershipApproverResolver {
  constructor(
    private readonly prisma: PrismaService,
    private readonly authz: SalesCrmAuthorizationService,
  ) {}

  async resolveForDepartment(departmentId: string, excludeUserIds: string[] = []): Promise<string | null> {
    const managers = await this.prisma.user.findMany({
      where: { departmentId, isActive: true, role: { name: 'MANAGER' }, ...(excludeUserIds.length ? { id: { notIn: excludeUserIds } } : {}) },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: { id: true },
    });
    for (const manager of managers) {
      const entitlement = await this.authz.snapshot(manager.id);
      if (entitlement.hasWorkspaceAccess && entitlement.actions.includes(OWNERSHIP_APPROVE_ACTION)) return manager.id;
    }
    return null;
  }

  async resolve(departmentIds: string[], excludeUserIds: string[] = []): Promise<ResolvedApprover[]> {
    const approvers: ResolvedApprover[] = [];
    for (const departmentId of departmentIds) {
      const approverId = await this.resolveForDepartment(departmentId, excludeUserIds);
      if (!approverId) {
        throw new BadRequestException({
          code: SALES_CRM_ERROR.NO_ELIGIBLE_APPROVER,
          message: 'Each affected department must have an active Manager with Sales CRM access, other than the requester and the proposed owner, to approve ownership transfers',
        });
      }
      approvers.push({ departmentId, approverId });
    }
    return approvers;
  }
}
