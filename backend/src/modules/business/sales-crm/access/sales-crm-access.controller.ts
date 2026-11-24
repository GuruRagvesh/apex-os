import { Body, Controller, Delete, Get, Param, Post, Put, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../../../shared/guards/jwt-auth.guard';
import { CurrentUser } from '../../../../shared/decorators/current-user.decorator';
import { SalesCrmAdmin } from './sales-crm-access.guard';
import { SalesCrmAuthorizationService } from './sales-crm-authorization.service';
import { SalesCrmAccessRequestsService } from './sales-crm-access-requests.service';
import { SalesCrmDepartmentAccessService } from './sales-crm-department-access.service';
import { SalesCrmMembershipService } from './sales-crm-membership.service';
import { publicEntitlement } from './sales-crm-entitlement';
import { SALES_CRM_ACTIONS, SALES_CRM_FUNCTIONS, SALES_CRM_FUNCTION_LABEL, ADMIN_ONLY_ACTIONS } from './sales-crm-access.constants';

/** Any signed-in user: their own (safe) entitlement and their own requests. */
@ApiTags('Sales CRM — Access')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('sales-crm/access')
export class SalesCrmMyAccessController {
  constructor(
    private readonly authz: SalesCrmAuthorizationService,
    private readonly requests: SalesCrmAccessRequestsService,
  ) {}

  @Get('me')
  async me(@CurrentUser() user: any) {
    return publicEntitlement(await this.authz.snapshot(user.id));
  }

  /** Function and action vocabulary for forms. Contains no user data. */
  @Get('catalog')
  catalog() {
    return {
      functions: SALES_CRM_FUNCTIONS.map((id) => ({ id, label: SALES_CRM_FUNCTION_LABEL[id] })),
      actions: SALES_CRM_ACTIONS.map((id) => ({ id, adminOnly: ADMIN_ONLY_ACTIONS.includes(id) })),
      scopeLevels: ['COMPANY', 'DEPARTMENT', 'TEAM', 'OWN'],
    };
  }

  /** Managers / Team Leads raise a request; the service checks role and scope. */
  @Post('requests')
  createRequest(@Body() body: any, @CurrentUser() user: any) {
    return this.requests.create(user.id, body ?? {});
  }

  @Get('requests/mine')
  myRequests(@CurrentUser() user: any) {
    return this.requests.mine(user.id);
  }

  @Post('requests/:id/cancel')
  cancel(@Param('id') id: string, @Body() body: any, @CurrentUser() user: any) {
    return this.requests.cancel(user.id, id, body?.reason);
  }

  /** What a Manager/Team Lead may see before requesting: summary only, in their scope. */
  @Get('requestable/:userId')
  requestable(@Param('userId') userId: string, @CurrentUser() user: any) {
    return this.requests.requestContext(user.id, userId);
  }
}

/** Sales CRM access administration. Apex ADMIN / SUPER_ADMIN only. */
@ApiTags('Sales CRM — Access administration')
@ApiBearerAuth()
@SalesCrmAdmin()
@Controller('sales-crm/access/admin')
export class SalesCrmAccessAdminController {
  constructor(
    private readonly authz: SalesCrmAuthorizationService,
    private readonly departments: SalesCrmDepartmentAccessService,
    private readonly members: SalesCrmMembershipService,
  ) {}

  /** Membership allowlist. Administrator-only (the guard requires crm.access.admin); every change is audited. */
  @Get('members')
  listMembers(@Query('state') state?: string) {
    return this.members.list(state);
  }

  @Put('members/:userId')
  upsertMember(@Param('userId') userId: string, @Body() body: any, @CurrentUser() actor: any) {
    return this.members.upsert(actor.id, userId, body ?? {});
  }

  @Delete('members/:userId')
  removeMember(@Param('userId') userId: string, @Body() body: any, @CurrentUser() actor: any) {
    return this.members.remove(actor.id, userId, body?.reason);
  }

  @Get('departments')
  listDepartments() {
    return this.departments.list();
  }

  @Get('departments/:id/preview')
  previewDepartment(@Param('id') id: string, @Query('enabled') enabled: string) {
    return this.departments.preview(id, enabled !== 'false');
  }

  /** Create User form: effective access for a person not yet saved. */
  @Post('preview')
  async previewNew(@Body() body: any) {
    return publicEntitlement(await this.authz.previewForNewUser(body?.roleId, body?.departmentId ?? null, body?.salesCrm ?? null));
  }

  @Put('departments/:id')
  setDepartment(@Param('id') id: string, @Body() body: any, @CurrentUser() actor: any) {
    return this.departments.set(actor.id, id, body?.enabled, body?.reason);
  }
}

/** Per-user access administration (kept on its original path). Admin only. */
@ApiTags('Sales CRM — Access administration')
@ApiBearerAuth()
@SalesCrmAdmin()
@Controller('sales-crm/access/users')
export class SalesCrmAccessUsersController {
  constructor(
    private readonly authz: SalesCrmAuthorizationService,
    private readonly requests: SalesCrmAccessRequestsService,
  ) {}

  @Get(':userId')
  view(@Param('userId') userId: string) {
    return this.authz.adminView(userId);
  }

  @Get(':userId/audit')
  audit(@Param('userId') userId: string, @Query('limit') limit?: string) {
    return this.authz.auditHistory(userId, limit ? Number(limit) || 100 : 100);
  }

  @Get(':userId/requests')
  userRequests(@Param('userId') userId: string) {
    return this.requests.forTarget(userId);
  }

  /** Edit User form: effective access the submitted settings would produce. */
  @Post(':userId/preview')
  async preview(@Param('userId') userId: string, @Body() body: any) {
    return publicEntitlement(await this.authz.previewForUser(userId, body?.salesCrm ?? null, body?.removal === true));
  }

  @Put(':userId')
  update(@Param('userId') userId: string, @Body() body: any, @CurrentUser() actor: any) {
    return this.authz.update(actor.id, userId, body ?? {});
  }

  @Delete(':userId')
  remove(@Param('userId') userId: string, @Body() body: any, @CurrentUser() actor: any) {
    return this.authz.remove(actor.id, userId, body?.reason, body?.expectedVersion);
  }
}
