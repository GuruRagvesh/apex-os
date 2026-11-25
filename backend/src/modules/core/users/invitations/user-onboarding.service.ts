import { Inject, Injectable, Logger, forwardRef } from '@nestjs/common';
import { UsersService } from '../users.service';
import { UserInvitationsService, WelcomeCrmLine } from './user-invitations.service';
import {
  CleanConfig,
  SalesCrmAccessUpdateInput,
  SalesCrmAuthorizationService,
} from '../../../business/sales-crm/access/sales-crm-authorization.service';
import { publicEntitlement, SalesCrmEntitlement } from '../../../business/sales-crm/access/sales-crm-entitlement';
import { companyDay, functionLabels } from '../../../business/sales-crm/access/sales-crm-access-messages';

export interface CreateUserInput {
  name: string;
  email: string;
  /** Legacy: an administrator-chosen password. Omit for invitation-first. */
  password?: string | null;
  roleId: string;
  departmentId?: string | null;
  joiningDate?: string;
  employeeId?: string | null;
  /** Optional Sales CRM section of the Create User form. */
  salesCrm?: SalesCrmAccessUpdateInput | null;
}

/**
 * Create User, invitation-first (Phase 0C): one Apex account, one optional
 * Sales CRM configuration saved in the same transaction, one invitation, one
 * welcome email. The CRM section is validated before anything is written, so
 * an invalid section never leaves a half-created account.
 */
@Injectable()
export class UserOnboardingService {
  private readonly logger = new Logger(UserOnboardingService.name);

  constructor(
    private readonly users: UsersService,
    private readonly invitations: UserInvitationsService,
    @Inject(forwardRef(() => SalesCrmAuthorizationService))
    private readonly salesCrm: SalesCrmAuthorizationService,
  ) {}

  async create(input: CreateUserInput, actorId: string) {
    const inviteFirst = input?.password === undefined || input?.password === null || input?.password === '';
    const crmInput = input?.salesCrm && typeof input.salesCrm === 'object' ? input.salesCrm : null;
    const clean: CleanConfig | null = crmInput ? await this.salesCrm.validateForRole(input.roleId, crmInput) : null;
    const now = this.salesCrm.now();

    const created = await this.users.create(
      {
        name: input?.name,
        email: input?.email,
        password: inviteFirst ? null : input.password,
        roleId: input?.roleId,
        departmentId: input?.departmentId,
        joiningDate: input?.joiningDate,
        employeeId: input?.employeeId,
      },
      actorId,
      {
        inviteFirst,
        inTransaction: clean
          ? async (tx, user) => {
            await this.salesCrm.applyInTx(tx, actorId, user.id, clean, now, { expectedVersion: null, action: 'PROFILE_CREATED_WITH_USER' });
          }
          : undefined,
      },
    );

    // In-app notice + reconciler baseline. Email is the invitation's job.
    let entitlement: SalesCrmEntitlement | null = null;
    try {
      entitlement = await this.salesCrm.announceNewUser(created.id);
    } catch (error: any) {
      this.logger.warn(`Sales CRM announcement for a new user failed: ${error?.message}`);
    }

    let invitation: { status: string; expiresAt: Date | null; deliveryStatus: string } | null = null;
    if (inviteFirst) {
      try {
        const crm = await this.welcomeCrmLine(created.id);
        const sent = await this.invitations.issue(created.id, actorId, { crm });
        invitation = { status: 'ACTIVE', expiresAt: sent.expiresAt, deliveryStatus: sent.deliveryStatus };
      } catch (error: any) {
        // The account stays; the administrator resends from the user's page.
        this.logger.warn(`Invitation could not be issued for a new user: ${error?.message}`);
        invitation = { status: 'NOT_SENT', expiresAt: null, deliveryStatus: 'FAILED' };
      }
    }

    return {
      ...created,
      passwordSetupRequired: inviteFirst,
      invitation,
      salesCrm: entitlement ? publicEntitlement(entitlement) : null,
    };
  }

  async resend(userId: string, actorId: string) {
    const crm = await this.welcomeCrmLine(userId);
    const sent = await this.invitations.issue(userId, actorId, { resend: true, crm });
    return { status: 'ACTIVE', expiresAt: sent.expiresAt, deliveryStatus: sent.deliveryStatus };
  }

  /** What the welcome email says about Sales CRM, from the central evaluator. */
  private async welcomeCrmLine(userId: string): Promise<WelcomeCrmLine | null> {
    try {
      const e = await this.salesCrm.prospectiveEntitlement(userId);
      if (!e) return null;
      if (e.hasWorkspaceAccess) return { functions: functionLabels(e.functions), startsOn: null };
      if (e.status === 'SCHEDULED') return { functions: functionLabels(e.functions), startsOn: e.startsAt ? companyDay(e.startsAt) : null };
      return null;
    } catch {
      return null;
    }
  }
}
