import { ForbiddenException, Injectable } from '@nestjs/common';
import { AccessPolicyService } from '../../../../common/services/access-policy.service';
import { SalesAccessService } from '../../../../common/services/sales-access.service';
import { canSeeTrainerRate, hasAction, isRecordOwner, RecordAccess } from '../common/sales-crm-record-access';

/**
 * What a caller may do with a trainer, from entitlement actions and relationships only (no role names).
 * Reads are company-wide with `trainers.view`; writes need `trainers.manage` plus the WP-08 mutation scope.
 */
@Injectable()
export class TrainerAccessPolicy {
  constructor(private readonly access: SalesAccessService, private readonly accessPolicy: AccessPolicyService) {}

  isAdmin(user: any): boolean {
    return this.accessPolicy.isAdmin(user);
  }

  /** 403 unless the caller's scope allows changing a trainer with this owner. */
  async assertCanMutate(user: any, ownerId: string | null | undefined): Promise<void> {
    await this.access.buildMasterMutationCheck(user, { ownerId: ownerId ?? null });
  }

  /** Non-throwing form of the same check, for the server-computed `access.canEdit`. */
  async canMutate(user: any, ownerId: string | null | undefined): Promise<boolean> {
    if (!hasAction(user, 'trainers.manage')) return false;
    try {
      await this.assertCanMutate(user, ownerId);
      return true;
    } catch (error) {
      if (error instanceof ForbiddenException) return false;
      throw error;
    }
  }

  async accessFor(user: any, ownerId: string | null | undefined): Promise<RecordAccess> {
    return { canEdit: await this.canMutate(user, ownerId) };
  }

  /** `dailyRate` and every trainer rate: `sourcing.trainer_budget.view`, the trainer's owner, Admin / Super Admin (D13-3). */
  canSeeRate(user: any, trainerOwnerId: string | null | undefined): boolean {
    return canSeeTrainerRate(user, trainerOwnerId, this.isAdmin(user));
  }

  /** IDENTITY and CONTRACT documents and their links: `trainers.manage`, the owner, Admin / Super Admin (D13-6). */
  canSeeRestrictedDocuments(user: any, trainerOwnerId: string | null | undefined): boolean {
    return this.isAdmin(user) || hasAction(user, 'trainers.manage') || isRecordOwner(user, trainerOwnerId);
  }
}
