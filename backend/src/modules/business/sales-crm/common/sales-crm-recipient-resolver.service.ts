import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { SalesAccessService } from '../../../../common/services/sales-access.service';
import { SalesCrmAuthorizationService } from '../access/sales-crm-authorization.service';
import { CRM_ROLE_ADMIN_MEMBER_WHERE } from '../access/sales-crm-access.constants';
import { SALES_CRM_LIFECYCLE_EVENTS, SalesCrmLifecycleEventCode } from './sales-crm-lifecycle-events';

export interface SalesCrmRecipientInput { eventType: SalesCrmLifecycleEventCode; actorId?: string | null; leadId?: string | null; requirementId?: string | null; followupId?: string | null; explicitTargetUserIds?: string[]; previousSourcingLeadId?: string | null; newSourcingLeadId?: string | null; /** lead.owner_changed only: the owner the lead was taken from. */ previousOwnerId?: string | null; }

/** Recipients per event (plan 18/19). The oversight scan is bounded too, so a large profile table cannot stall a write. */
export const SALES_CRM_MAX_RECIPIENTS = 200;
const MAX_OVERSIGHT_CANDIDATES = 500;
const OVERSIGHT_ACTION = 'crm.access.admin';

/**
 * WP-20 (D5/D7): who is told about a lifecycle event. Direct recipients (explicit targets and the record's
 * stakeholders) and oversight users (the evaluated `crm.access.admin` action, never a role name) are merged into one
 * list. Every candidate must hold workspace access and have the record in scope at send time. One entry per user,
 * capped at SALES_CRM_MAX_RECIPIENTS. Entitlement snapshots are cached for the one call.
 */
@Injectable()
export class SalesCrmRecipientResolverService {
  constructor(
    private readonly authorization: SalesCrmAuthorizationService,
    private readonly access: SalesAccessService,
  ) {}

  /**
   * Dashboard observers receive only a refresh hint, never a bell notification or popup. Called after commit
   * with the plain client (SalesCrmEventsService.deliverAfterCommit), never inside a write transaction.
   */
  async dashboardObservers(tx: Prisma.TransactionClient, input: SalesCrmRecipientInput): Promise<string[]> {
    const candidates = await tx.user.findMany({
      where: { isActive: true, isSystemAccount: false,
        salesCrmMember: { is: { state: 'ACTIVE' } } },
      select: { id: true },
    });
    const result: string[] = [];
    for (const { id } of candidates) {
      const entitlement = await this.authorization.snapshot(id, undefined, tx);
      if (!entitlement?.hasWorkspaceAccess || !entitlement.actions.includes('dashboard.analytics.view')) continue;
      let leadId = input.leadId;
      if (!leadId && input.followupId) leadId = (await tx.followUp.findUnique({ where: { id: input.followupId }, select: { leadId: true } }))?.leadId;
      // Both the previous and receiving teams must discard their cached counts after a transfer.
      // A data-free hint is safe for dashboard viewers; the subsequent read rechecks their scope.
      if (input.eventType === 'lead.owner_changed' || input.eventType === 'lead.transferred') {
        result.push(id);
        continue;
      }
      if (leadId) {
        const where = await this.access.buildLeadWhereForUser({}, { id, salesCrmEntitlement: entitlement }, { includeGrants: false, db: tx });
        // Archiving must also invalidate a lead that was previously visible. Keep all authority predicates.
        const includeArchived = (value: any): any => Array.isArray(value) ? value.map(includeArchived)
          : value && typeof value === 'object' && !(value instanceof Date)
            ? Object.fromEntries(Object.entries(value).filter(([key]) => key !== 'deletedAt').map(([key, item]) => [key, includeArchived(item)])) : value;
        if (!(await tx.lead.count({ where: { AND: [{ id: leadId }, includeArchived(where)] } }))) continue;
      } else if (input.eventType !== 'import.completed') continue;
      result.push(id);
    }
    return result;
  }

  async resolve(tx: Prisma.TransactionClient, input: SalesCrmRecipientInput): Promise<string[]> {
    const config = SALES_CRM_LIFECYCLE_EVENTS[input.eventType];
    const direct = new Set<string>((input.explicitTargetUserIds ?? []).filter(Boolean));
    let followupLeadId: string | null = null;
    let leadOwnerId: string | null = null;
    let recordFound = false;
    if (input.requirementId) {
      const requirement: any = await (tx as any).requirement.findUnique({ where: { id: input.requirementId }, select: { ownerId: true, createdById: true, sourcingLeadId: true, lead: { select: { ownerId: true } } } });
      leadOwnerId = requirement?.lead?.ownerId ?? null;
      recordFound = Boolean(requirement);
      if (requirement && config.notifyStakeholders) [requirement.ownerId, requirement.createdById, requirement.sourcingLeadId, requirement.lead?.ownerId].filter(Boolean).forEach((id: string) => direct.add(id));
    } else if (input.leadId) {
      const lead: any = await (tx as any).lead.findUnique({ where: { id: input.leadId }, select: { ownerId: true } });
      leadOwnerId = lead?.ownerId ?? null;
      recordFound = Boolean(lead);
      if (lead?.ownerId && config.notifyStakeholders) direct.add(lead.ownerId);
    }
    // 18 Dec 2026: the owner's team lead and manager hear about new leads, stage moves, requirements and reassignments.
    // Candidates come from team and department links (never role names); each still passes the scope check below.
    if (config.notifyLeaders && leadOwnerId) {
      for (const id of await this.leaderCandidates(tx, leadOwnerId)) direct.add(id);
    }
    if (input.followupId) {
      const followup: any = await (tx as any).followUp.findUnique({ where: { id: input.followupId }, select: { createdById: true, leadId: true, lead: { select: { ownerId: true } } } });
      followupLeadId = followup?.leadId ?? null;
      recordFound = recordFound || Boolean(followup);
      if (followup?.createdById && config.notifyStakeholders) direct.add(followup.createdById);
      if (followup?.lead?.ownerId && config.notifyStakeholders) direct.add(followup.lead.ownerId);
    }
    if (input.eventType === 'requirement.sourcing_lead_changed') {
      if (input.previousSourcingLeadId) direct.add(input.previousSourcingLeadId);
      if (input.newSourcingLeadId) direct.add(input.newSourcingLeadId);
    }
    // Defence in depth: whoever the candidate came from, only active, non-system accounts can receive anything.
    // The entitlement evaluator also refuses them; this pins it here so a change there cannot widen recipients.
    // The previous owner is told only while the lead is still in their scope (e.g. a team lead who handed it to a member):
    // the bell hides a row whose lead the reader cannot see, so there is no exemption from the scope check.
    const previousOwnerId = input.eventType === 'lead.owner_changed' && input.previousOwnerId && !direct.has(input.previousOwnerId) ? input.previousOwnerId : null;
    // 19 Dec 2026 (owner): the person who made the change gets their own copy too (bell only; record() clears the popup).
    // Only when the record exists; they still pass the active-account, workspace-access and record-scope checks below.
    if (config.notifyActor && input.actorId && recordFound) direct.add(input.actorId);
    const eligibleDirect = new Set<string>();
    if (direct.size || previousOwnerId) {
      const rows: any[] = await (tx as any).user.findMany({ where: { id: { in: [...direct, ...(previousOwnerId ? [previousOwnerId] : [])] }, isActive: true, isSystemAccount: false }, select: { id: true } });
      for (const row of rows) eligibleDirect.add(row.id);
    }
    const oversight = new Set<string>();
    if (config.notifyAdmins) {
      // Active, non-system candidates; the evaluated action decides below.
      const rows: any[] = await (tx as any).user.findMany({
        // A live access profile, or CRM access through the Apex role (admins usually have no profile row; found in local testing).
        where: { isActive: true, isSystemAccount: false, OR: [{ salesCrmAccessProfile: { is: { endedAt: null } } }, CRM_ROLE_ADMIN_MEMBER_WHERE] },
        select: { id: true },
        orderBy: { id: 'asc' },
        take: MAX_OVERSIGHT_CANDIDATES,
      });
      // An administrator who made the change is checked here too (notifyAdminActor), even when they are also a stakeholder.
      for (const row of rows ?? []) if (!direct.has(row.id) || (config.notifyAdminActor && row.id === input.actorId)) oversight.add(row.id);
    }

    const allowed = new Set<string>();
    const consider = async (userId: string, requireOversightAction: boolean) => {
      if (allowed.size >= SALES_CRM_MAX_RECIPIENTS || allowed.has(userId)) return;
      if (userId === input.actorId && !config.includeActor && !config.notifyActor && !(requireOversightAction && config.notifyAdminActor)) return;
      // On the transaction connection: a lookup from the pool while this transaction holds its connection made concurrent
      // writes wait on each other past the 5 s limit once administrators are told about follow-ups (s19, 18 Dec 2026).
      const entitlement = await this.authorization.snapshot(userId, undefined, tx);
      if (!entitlement?.hasWorkspaceAccess) return;
      if (requireOversightAction && !(entitlement.actions ?? []).includes(OVERSIGHT_ACTION)) return;
      if (await this.hasRecordScope(tx, userId, entitlement, input, config.entityType, followupLeadId)) allowed.add(userId);
    };
    for (const userId of direct) if (eligibleDirect.has(userId)) await consider(userId, false);
    if (previousOwnerId && eligibleDirect.has(previousOwnerId)) await consider(previousOwnerId, false);
    for (const userId of oversight) await consider(userId, true);
    return [...allowed];
  }

  /**
   * Team leads of the owner's active teams and managers with access to the owner's departments. Bounded and read on
   * the transaction client; failures return no candidates rather than failing the business write.
   */
  private async leaderCandidates(tx: Prisma.TransactionClient, ownerId: string): Promise<string[]> {
    try {
      const db = tx as any;
      const owner: any = await db.user.findUnique({ where: { id: ownerId }, select: { departmentId: true, salesCrmMember: { select: { departmentId: true } }, departmentMemberships: { select: { departmentId: true } } } });
      if (!owner) return [];
      const departmentIds = [...new Set([owner.departmentId, owner.salesCrmMember?.departmentId, ...(owner.departmentMemberships ?? []).map((m: any) => m.departmentId)].filter(Boolean))];
      const [teams, managers] = await Promise.all([
        db.team.findMany({ where: { isActive: true, teamLeadId: { not: null }, members: { some: { userId: ownerId } } }, select: { teamLeadId: true }, take: 20 }),
        departmentIds.length ? db.managerDeptAccess.findMany({ where: { departmentId: { in: departmentIds } }, select: { managerId: true }, take: 20 }) : Promise.resolve([]),
      ]);
      const ids = [...(teams as any[]).map((t) => t.teamLeadId), ...(managers as any[]).map((m) => m.managerId)].filter((id) => id && id !== ownerId);
      return [...new Set<string>(ids)];
    } catch {
      return [];
    }
  }

  /**
   * Is the record in this user's scope right now? The where-clause comes from the shared scope builders and is
   * counted on the transaction client, so a record created in this same transaction is visible. Fails closed.
   */
  private async hasRecordScope(tx: Prisma.TransactionClient, userId: string, entitlement: any, input: SalesCrmRecipientInput, entityType: string, followupLeadId: string | null): Promise<boolean> {
    const user = { id: userId, salesCrmEntitlement: entitlement };
    try {
      if (input.requirementId) {
        const where = await this.access.buildRequirementWhere(user);
        return (await (tx as any).requirement.count({ where: { AND: [{ id: input.requirementId }, where] } })) > 0;
      }
      const leadId = followupLeadId ?? input.leadId;
      if (leadId) {
        // Grants are read on the transaction client too: a reassignment writes the previous owner's read grant in the same
        // transaction, and without it that person was dropped from "Lead moved" (found in local testing, 18 Dec 2026).
        const where = await this.access.buildLeadWhereForUser({}, user, { db: tx });
        return (await (tx as any).lead.count({ where: { AND: [{ id: leadId }, where] } })) > 0;
      }
      // Workspace-level events (system.alert, import.completed) carry no record. Client, trainer and deal events have no
      // scope builder here (they are audit-only), so they fail closed instead of guessing.
      return entityType === 'system';
    } catch {
      return false;
    }
  }
}
