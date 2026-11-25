import { Injectable } from '@nestjs/common';
import { AccessPolicyService } from '../../../../common/services/access-policy.service';

export interface LeadAccessRecord {
  ownerId?: string | null;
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
    return user?.role?.name === 'MANAGER' && actions.includes('leads.update');
  }

  /** Owner, a scoped Manager, or Admin / Super Admin. A former owner is read-only. */
  canMutate(lead: LeadAccessRecord, user: any): boolean {
    return this.isAdmin(user) || this.isOwner(lead, user) || this.isScopedManager(user);
  }

  private hasContactAction(user: any): boolean {
    const actions: string[] = user?.salesCrmEntitlement?.actions ?? [];
    return actions.includes('leads.contact.view');
  }

  canViewContact(lead: LeadAccessRecord, user: any): boolean {
    return this.isAdmin(user) || this.isOwner(lead, user) || this.isFormerOwner(lead, user) || this.hasContactAction(user);
  }

  /** Activity and follow-up text flagged as containing contact details: Admin / Super Admin or the owner. */
  canViewActivitySensitive(lead: LeadAccessRecord, user: any): boolean {
    return this.isAdmin(user) || this.isOwner(lead, user);
  }
}
