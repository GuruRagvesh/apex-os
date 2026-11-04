import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { SalesCrmAuthorizationService } from '../access/sales-crm-authorization.service';
import { SALES_CRM_LIFECYCLE_EVENTS, SalesCrmLifecycleEventCode } from './sales-crm-lifecycle-events';

export interface SalesCrmRecipientInput { eventType: SalesCrmLifecycleEventCode; actorId?: string | null; leadId?: string | null; requirementId?: string | null; followupId?: string | null; explicitTargetUserIds?: string[]; previousSourcingLeadId?: string | null; newSourcingLeadId?: string | null; }

@Injectable()
export class SalesCrmRecipientResolverService {
  constructor(private readonly authorization: SalesCrmAuthorizationService) {}
  async resolve(tx: Prisma.TransactionClient, input: SalesCrmRecipientInput): Promise<string[]> {
    const config = SALES_CRM_LIFECYCLE_EVENTS[input.eventType];
    const recipients = new Set((input.explicitTargetUserIds ?? []).filter(Boolean));
    if (input.requirementId) {
      const requirement: any = await (tx as any).requirement.findUnique({ where: { id: input.requirementId }, select: { ownerId: true, createdById: true, sourcingLeadId: true, lead: { select: { ownerId: true } } } });
      if (requirement && config.notifyStakeholders) [requirement.ownerId, requirement.createdById, requirement.sourcingLeadId, requirement.lead?.ownerId].filter(Boolean).forEach((id: string) => recipients.add(id));
    } else if (input.leadId) {
      const lead: any = await (tx as any).lead.findUnique({ where: { id: input.leadId }, select: { ownerId: true } });
      if (lead?.ownerId && config.notifyStakeholders) recipients.add(lead.ownerId);
    }
    if (input.followupId) {
      const followup: any = await (tx as any).followUp.findUnique({ where: { id: input.followupId }, select: { createdById: true, lead: { select: { ownerId: true } } } });
      if (followup?.createdById && config.notifyStakeholders) recipients.add(followup.createdById);
      if (followup?.lead?.ownerId && config.notifyStakeholders) recipients.add(followup.lead.ownerId);
    }
    if (input.eventType === 'requirement.sourcing_lead_changed') {
      if (input.previousSourcingLeadId) recipients.add(input.previousSourcingLeadId);
      if (input.newSourcingLeadId) recipients.add(input.newSourcingLeadId);
    }
    if (config.notifyAdmins) {
      const admins: any[] = await (tx as any).user.findMany({ where: { isActive: true, isSystemAccount: false, role: { name: { in: ['ADMIN', 'SUPER_ADMIN'] } } }, select: { id: true } });
      admins.forEach((admin) => recipients.add(admin.id));
    }
    const allowed: string[] = [];
    for (const userId of recipients) {
      if (userId === input.actorId && !config.includeActor) continue;
      const entitlement = await this.authorization.snapshot(userId);
      if (entitlement.hasWorkspaceAccess) allowed.push(userId);
    }
    return [...new Set(allowed)];
  }
}
