import { ForbiddenException, Injectable } from '@nestjs/common';
import { AccessPolicyService } from '../../../../common/services/access-policy.service';
import { SalesAccessService } from '../../../../common/services/sales-access.service';
import { canSeeClientCommercial, canSeeTrainerRate, hasAction, isRecordOwner, RecordAccess } from '../common/sales-crm-record-access';

/**
 * What a caller may do with a client, from entitlement actions and relationships only (no role names).
 * Reads are company-wide with `clients.view` (approved doc 05); writes need `clients.manage` plus the WP-08
 * mutation scope (owner, or DEPARTMENT / TEAM scope over the owner, or COMPANY scope).
 */
@Injectable()
export class ClientAccessPolicy {
  constructor(private readonly access: SalesAccessService, private readonly accessPolicy: AccessPolicyService) {}

  isAdmin(user: any): boolean {
    return this.accessPolicy.isAdmin(user);
  }

  /** 403 unless the caller's scope allows changing a client with this owner. */
  async assertCanMutate(user: any, ownerId: string | null | undefined): Promise<void> {
    await this.access.buildMasterMutationCheck(user, { ownerId: ownerId ?? null });
  }

  /** Non-throwing form of the same check, for the server-computed `access.canEdit`. */
  async canMutate(user: any, ownerId: string | null | undefined): Promise<boolean> {
    if (!hasAction(user, 'clients.manage')) return false;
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

  /** `paymentTerms` and `logisticsValue`: `clients.manage`, the client's owner, Admin / Super Admin (D13-3). */
  canSeeCommercial(user: any, ownerId: string | null | undefined): boolean {
    return canSeeClientCommercial(user, ownerId, this.isAdmin(user));
  }

  /** A trainer's `dailyRate` inside a client payload follows the trainer rule, not the client rule. */
  canSeeTrainerRate(user: any, trainerOwnerId: string | null | undefined): boolean {
    return canSeeTrainerRate(user, trainerOwnerId, this.isAdmin(user));
  }

  /** `ALL_AUTHORIZED_USERS` notes are for every viewer; `OWNER` notes for their author and Admin / Super Admin. */
  canSeeNote(user: any, note: { visibility: string; createdById: string | null }): boolean {
    return note.visibility === 'ALL_AUTHORIZED_USERS' || isRecordOwner(user, note.createdById) || this.isAdmin(user);
  }
}
