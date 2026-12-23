import { ForbiddenException, Injectable } from '@nestjs/common';
import { AccessPolicyService } from '../../../../common/services/access-policy.service';

/**
 * The operations a non-owner may perform on a lead visible in the shared CRM directory, each tied to the existing action
 * entitlement that stays authoritative. Nothing here widens `canMutate` (stage, core fields, owner, archive).
 */
export const LEAD_OPERATION_ACTIONS = {
  addActivity: 'leads.activity.create',
  manageFollowups: 'followups.manage',
  addRequirement: 'requirements.manage',
} as const;
export type LeadOperation = keyof typeof LEAD_OPERATION_ACTIONS;

export interface LeadAccessRecord {
  ownerId?: string | null;
  /** The Apex department the lead is routed to (owner / team scoping), not the prospect's own department. */
  departmentId?: string | null;
  accessGrants?: Array<{ userId?: string | null; revokedAt?: Date | null }>;
}

/**
 * Lead-level rules (ported from the standalone CRM's LeadAccessService):
 * who may change a lead, who sees its contact data, who sees sensitive
 * activity text, and who is a read-only former owner. Record scope itself
 * (which leads a user can reach at all) stays in SalesAccessService.
 *
 * Contact data (D09-7): visible to Admin / Super Admin, the owner and a
 * former owner (live grant). The `leads.contact.view` action additionally
 * lets a user with an explicit grant of that action see contact data on the
 * leads already in their scope. It is deliberately not a precondition for
 * owners: no function baseline grants the action, so requiring it would hide
 * contact data from every ordinary owner.
 */
@Injectable()
export class LeadAccessPolicy {
  constructor(private readonly access: AccessPolicyService) {}

  /** Keep policy evaluation compatible with both hydrated users and JWT-shaped users. */
  private roleName(user: any): string {
    const resolver = (this.access as any)?.roleName;
    if (typeof resolver === 'function') return resolver.call(this.access, user);
    const raw = user?.role?.name ?? user?.role ?? user?.roleName ?? '';
    return String(raw).trim().toUpperCase();
  }

  isAdmin(user: any): boolean {
    return this.access.isAdmin(user);
  }

  isOwner(lead: LeadAccessRecord, user: any): boolean {
    return Boolean(user?.id) && lead.ownerId === user.id;
  }

  isFormerOwner(lead: LeadAccessRecord, user: any): boolean {
    return Boolean(user?.id) && Boolean(lead.accessGrants?.some((grant) => grant.userId === user.id && !grant.revokedAt));
  }

  /**
   * A MANAGER holding `leads.update` works the leads of their effective CRM scope. Every caller loads the lead through
   * `findAccessibleLead`, so a lead outside the manager's department scope never reaches this rule. Contact details are not
   * part of it (see `canViewContact`).
   */
  private isScopedManager(user: any): boolean {
    const actions: string[] = user?.salesCrmEntitlement?.actions ?? [];
    return this.roleName(user) === 'MANAGER' && actions.includes('leads.update');
  }

  /** Owner, a scoped Manager, or Admin / Super Admin. A former owner is read-only. */
  canMutate(lead: LeadAccessRecord, user: any): boolean {
    return this.isAdmin(user) || this.isOwner(lead, user) || this.isScopedManager(user);
  }

  /**
   * Stage change: the owner or Admin / Super Admin only. Kept separate from `canMutate` so the shared-lead operations below can
   * never reach the stage, and so a scoped Manager's other rights are decided on their own.
   */
  canChangeStage(lead: LeadAccessRecord, user: any): boolean {
    return this.isAdmin(user) || this.isOwner(lead, user);
  }

  private hasAction(user: any, action: string): boolean {
    const actions: string[] = user?.salesCrmEntitlement?.actions ?? [];
    return actions.includes(action);
  }

  /**
   * Shared-lead operational access: add an ordinary activity, add or complete a follow-up, add a requirement. The caller must
   * first resolve the lead through `SalesAccessService.findDirectoryLead`, which proves that it is an active lead visible in
   * the shared directory. Ordinary Employee, Team Lead and Manager roles hold this narrow collaboration capability; other
   * roles need the operation's explicit action entitlement.
   * Ownership is not required, and nothing else (stage, core fields, owner, archive, contact data) follows from it.
   */
  canPerformOperation(user: any, operation: LeadOperation): boolean {
    if (this.hasAction(user, LEAD_OPERATION_ACTIONS[operation])) return true;
    // The shared-directory collaboration slice is a narrow role capability for ordinary CRM workers. Keeping it here,
    // instead of adding the broad existing actions to their entitlement, prevents it from unlocking call logs, notes,
    // messages, voice notes, stage changes, core edits or ownership changes that reuse those wider action ids elsewhere.
    return ['EMPLOYEE', 'TEAM_LEAD', 'MANAGER'].includes(this.roleName(user))
      && user?.salesCrmEntitlement?.hasWorkspaceAccess !== false;
  }

  /**
   * Service-level check for a shared-lead operation; call it only after the lead was loaded with
   * `findDirectoryLead(...)` (which already proved directory visibility). The route guard has already required the
   * workspace guard has already established active CRM access. The operation-specific policy is repeated here so this path
   * never implies any broader lead mutation right. The owner and administrators keep exactly their existing behaviour.
   */
  assertOperation(lead: LeadAccessRecord, user: any, operation: LeadOperation): void {
    if (this.isAdmin(user) || this.isOwner(lead, user)) return;
    if (!this.canPerformOperation(user, operation)) {
      const action = LEAD_OPERATION_ACTIONS[operation];
      throw new ForbiddenException({ code: 'SALES_CRM_ACTION_REQUIRED', message: 'Your Sales CRM access does not include this action.', actions: [action] });
    }
  }

  private hasContactAction(user: any): boolean {
    const actions: string[] = user?.salesCrmEntitlement?.actions ?? [];
    return actions.includes('leads.contact.view');
  }

  /**
   * The routing Manager of a lead: a MANAGER with active Sales CRM access whose CRM scope covers the department the lead is
   * routed to (COMPANY scope covers every lead). Decided from the lead and the caller's own entitlement only, so it holds on
   * every path, including the shared directory, without trusting how the caller loaded the lead. Team Leads (see
   * `isTeamLeadOf`) and Employees are never routing managers, and a Manager with TEAM or OWN scope is not one either (fails closed).
   */
  isRoutingManager(lead: LeadAccessRecord, user: any): boolean {
    if (this.roleName(user) !== 'MANAGER') return false;
    const entitlement = user?.salesCrmEntitlement;
    if (!entitlement || entitlement.hasWorkspaceAccess === false) return false;
    const scope = entitlement.scope;
    if (scope?.level === 'COMPANY') return true;
    if (scope?.level === 'DEPARTMENT') {
      const departmentIds: string[] = Array.isArray(scope.departmentIds) ? scope.departmentIds : [];
      return Boolean(lead.departmentId) && departmentIds.includes(lead.departmentId as string);
    }
    return false;
  }

  /**
   * The Team Lead over a lead (owner, 23 Dec 2026): a TEAM_LEAD with active Sales CRM access whose team holds the lead's owner, or
   * whose department scope covers a lead nobody owns. The team is resolved with the entitlement (`leadTeamUserIds`: juniors only), so a
   * lead of a peer or a senior keeps its details hidden. It gives sight of the lead, never the right to change it.
   */
  isTeamLeadOf(lead: LeadAccessRecord, user: any): boolean {
    if (this.roleName(user) !== 'TEAM_LEAD') return false;
    const entitlement = user?.salesCrmEntitlement;
    if (!entitlement || entitlement.hasWorkspaceAccess === false) return false;
    const scope = entitlement.scope;
    if (lead.ownerId) return Boolean(scope?.leadTeamUserIds?.includes(lead.ownerId));
    return scope?.level === 'DEPARTMENT' && Boolean(lead.departmentId) && Boolean(scope.departmentIds?.includes(lead.departmentId));
  }

  /** The lead's routing Manager or Team Lead: they see everything on it. */
  leadsTheTeamOf(lead: LeadAccessRecord, user: any): boolean {
    return this.isRoutingManager(lead, user) || this.isTeamLeadOf(lead, user);
  }

  /** Contact data: Admin / Super Admin, the owner, a former owner, the lead's routing Manager or Team Lead, or `leads.contact.view`. */
  canViewContact(lead: LeadAccessRecord, user: any): boolean {
    return this.isAdmin(user) || this.isOwner(lead, user) || this.isFormerOwner(lead, user) || this.leadsTheTeamOf(lead, user) || this.hasContactAction(user);
  }

  /** Activity, follow-up and note text flagged as containing contact details: Admin / Super Admin, the owner, the routing Manager or the Team Lead. */
  canViewActivitySensitive(lead: LeadAccessRecord, user: any): boolean {
    return this.isAdmin(user) || this.isOwner(lead, user) || this.leadsTheTeamOf(lead, user);
  }
}
