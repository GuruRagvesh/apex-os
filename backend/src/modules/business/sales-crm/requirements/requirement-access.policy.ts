import { CLIENT_COMMERCIAL_CATEGORIES, TRAINER_COMMERCIAL_CATEGORIES } from './requirement-file.rules';
import { ForbiddenException, Injectable } from '@nestjs/common';
import { SalesAccessService } from '../../../../common/services/sales-access.service';
import { AccessPolicyService } from '../../../../common/services/access-policy.service';
import { PrismaService } from '../../../../prisma/prisma.service';
import { canSeeTrainerRate, hasAction, isRecordOwner } from '../common/sales-crm-record-access';

/** The relationship fields of a requirement the rules read (a lead's owner arrives as `lead.ownerId`). */
export interface RequirementRelations {
  id: string;
  ownerId?: string | null;
  createdById?: string | null;
  sourcingLeadId?: string | null;
  lead?: { ownerId?: string | null } | null;
}

/**
 * What a caller may do with a requirement, from entitlement actions, relationships and scope only. No role name is
 * read anywhere in this file (D12-11): administrators hold every action at COMPANY scope, so they pass through the
 * same functions as everyone else.
 *
 * Scope: a requirement is in scope when it matches `SalesAccessService.buildRequirementWhere` (owner, creator, sourcing
 * lead or the linked lead's owner, widened by the person's DEPARTMENT, TEAM or COMPANY scope). The same predicate
 * decides who may read it (404 when false) and who may change it (403 when false).
 */
@Injectable()
export class RequirementAccessPolicy {
  constructor(
    private readonly access: SalesAccessService,
    private readonly prisma: PrismaService,
    private readonly accessPolicy: AccessPolicyService,
  ) {}

  isAdmin(user: any): boolean {
    return this.accessPolicy.isAdmin(user);
  }

  /** Prisma `where` that limits a query to the requirements the caller may see. */
  viewWhere(user: any): Promise<any> {
    return this.access.buildRequirementWhere(user);
  }

  async inScope(user: any, requirementId: string): Promise<boolean> {
    const where = await this.viewWhere(user);
    return Boolean(await this.prisma.requirement.findFirst({ where: { AND: [{ id: requirementId }, where] }, select: { id: true } }));
  }

  isRelated(user: any, requirement: RequirementRelations): boolean {
    return [requirement.ownerId, requirement.createdById, requirement.sourcingLeadId, requirement.lead?.ownerId].some((id) => isRecordOwner(user, id));
  }

  /** 403 unless the caller holds at least one of the actions (the guard only supports "all of"). */
  assertAnyAction(user: any, actions: readonly string[]): void {
    if (!actions.some((action) => hasAction(user, action))) {
      throw new ForbiddenException({ code: 'SALES_CRM_ACTION_REQUIRED', message: 'Your Sales CRM access does not include this action.', actions: [...actions] });
    }
  }

  /** Edit core fields, change the owner: `requirements.manage` and the requirement in scope. */
  async canEdit(user: any, requirement: RequirementRelations): Promise<boolean> {
    return hasAction(user, 'requirements.manage') && (await this.inScope(user, requirement.id));
  }

  async assertCanEdit(user: any, requirement: RequirementRelations): Promise<void> {
    if (!(await this.canEdit(user, requirement))) throw new ForbiddenException('You cannot change this requirement');
  }

  /** Budget mutation (D12-5, D12-11): `requirements.manage` and `requirements.budget.view` and scope. */
  async canMutateBudget(user: any, requirement: RequirementRelations): Promise<boolean> {
    return hasAction(user, 'requirements.manage') && hasAction(user, 'requirements.budget.view') && (await this.inScope(user, requirement.id));
  }

  /** Activity and notes: `requirements.manage` or `sourcing.work`, and in scope. */
  async canContribute(user: any, requirement: RequirementRelations): Promise<boolean> {
    return (hasAction(user, 'requirements.manage') || hasAction(user, 'sourcing.work')) && (await this.inScope(user, requirement.id));
  }

  async assertCanContribute(user: any, requirement: RequirementRelations): Promise<void> {
    if (!(await this.canContribute(user, requirement))) throw new ForbiddenException('You cannot add to this requirement');
  }

  /** Sourcing actions: `sourcing.work` and (the sourcing lead, or in scope). */
  async canSource(user: any, requirement: RequirementRelations): Promise<boolean> {
    return hasAction(user, 'sourcing.work') && (isRecordOwner(user, requirement.sourcingLeadId) || (await this.inScope(user, requirement.id)));
  }

  async assertCanSource(user: any, requirement: RequirementRelations): Promise<void> {
    if (!(await this.canSource(user, requirement))) throw new ForbiddenException('You cannot run sourcing for this requirement');
  }

  /** Fulfilment status: `delivery.work` and in scope. */
  async canDeliver(user: any, requirement: RequirementRelations): Promise<boolean> {
    return hasAction(user, 'delivery.work') && (await this.inScope(user, requirement.id));
  }

  /** Requirement budget, commercial value, cost per unit: the budget action, the owner or the linked lead's owner. */
  canSeeBudget(user: any, requirement: RequirementRelations): boolean {
    return hasAction(user, 'requirements.budget.view') || isRecordOwner(user, requirement.ownerId) || isRecordOwner(user, requirement.lead?.ownerId);
  }

  /** Trainer budget and a trainer's rate on this requirement: the trainer rule (WP-13), plus the sourcing lead and the requirement's owner. */
  canSeeTrainerRates(user: any, requirement: RequirementRelations, trainerOwnerId?: string | null): boolean {
    return canSeeTrainerRate(user, trainerOwnerId, this.isAdmin(user)) || isRecordOwner(user, requirement.sourcingLeadId) || isRecordOwner(user, requirement.ownerId);
  }

  /**
   * Whether the caller may use "I uploaded it" as a reason to read a Trainer PO: right now they must still be an active user,
   * hold `sourcing.work` in their current entitlement, and have the requirement in their current scope. The caller is the
   * live session user, so a revoked entitlement, an inactive account or a lost scope all make this false at once. Computed once
   * per request and passed to `canViewDocumentCategory`.
   */
  async isActiveSourcerInScope(user: any, requirementId: string): Promise<boolean> {
    if (!user?.id || user.isActive === false || !hasAction(user, 'sourcing.work')) return false;
    const active = await this.prisma.user.count({ where: { id: user.id, isActive: true } });
    return active === 1 && (await this.inScope(user, requirementId));
  }

  /**
   * Who may read the content of a document of this category. Client purchase orders and invoices carry client commercial
   * terms (the budget rule); trainer purchase orders and invoices carry trainer rates (the trainer-rate rule); every other
   * category follows the requirement itself. Nothing here widens the budget or rate rules, with one exception the business
   * approved: the person who uploaded a Trainer PO may read that file back while `own.eligible` holds (see
   * `isActiveSourcerInScope`). Uploader identity alone never authorizes: without the live checks it grants nothing, and it
   * never applies to another person's upload, to trainer invoices, or to any other category.
   */
  canViewDocumentCategory(user: any, requirement: RequirementRelations, category: string, own?: { uploadedById: string | null | undefined; eligible: boolean }): boolean {
    if (CLIENT_COMMERCIAL_CATEGORIES.includes(category)) return this.canSeeBudget(user, requirement);
    if (TRAINER_COMMERCIAL_CATEGORIES.includes(category)) {
      if (this.canSeeTrainerRates(user, requirement)) return true;
      return category === 'TRAINER_PO' && Boolean(own?.eligible) && isRecordOwner(user, own?.uploadedById);
    }
    return true;
  }

  /** Note visibility: shared notes for every viewer, private notes for their author and administrators. */
  canSeeNote(user: any, note: { visibility: string; createdById: string | null }): boolean {
    return note.visibility === 'ALL_AUTHORIZED_USERS' || isRecordOwner(user, note.createdById) || this.isAdmin(user);
  }
}
