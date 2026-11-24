import { CanActivate, ExecutionContext, ForbiddenException, Injectable, SetMetadata, UseGuards, UseInterceptors, applyDecorators } from '@nestjs/common';
import { SalesCrmPersonNameInterceptor } from '../common/sales-crm-person';
import { Reflector } from '@nestjs/core';
import { JwtAuthGuard } from '../../../../shared/guards/jwt-auth.guard';
import { SALES_CRM_ERROR, SalesCrmAction, SalesCrmFunctionId } from './sales-crm-access.constants';
import { SalesCrmEntitlement } from './sales-crm-entitlement';
import { SalesCrmAuthorizationService } from './sales-crm-authorization.service';

export const SALES_CRM_REQUIREMENTS = 'salesCrmRequirements';

export interface SalesCrmRequirements {
  workspace?: boolean;
  functions?: SalesCrmFunctionId[];
  actions?: SalesCrmAction[];
  admin?: boolean;
}

/** Key on the request (and on request.user) where the evaluated snapshot is cached. */
export const SALES_CRM_ENTITLEMENT_KEY = 'salesCrmEntitlement';

function mergeRequirements(reflector: Reflector, context: ExecutionContext): SalesCrmRequirements {
  const handler = reflector.get<SalesCrmRequirements[] | undefined>(SALES_CRM_REQUIREMENTS, context.getHandler()) ?? [];
  const klass = reflector.get<SalesCrmRequirements[] | undefined>(SALES_CRM_REQUIREMENTS, context.getClass()) ?? [];
  const all = [...klass, ...handler];
  return {
    workspace: all.some((r) => r.workspace),
    functions: [...new Set(all.flatMap((r) => r.functions ?? []))],
    actions: [...new Set(all.flatMap((r) => r.actions ?? []))],
    admin: all.some((r) => r.admin),
  };
}

function appendRequirement(requirement: SalesCrmRequirements) {
  return (target: any, key?: string | symbol, descriptor?: PropertyDescriptor) => {
    const where = descriptor ? descriptor.value : target;
    const existing: SalesCrmRequirements[] = Reflect.getMetadata(SALES_CRM_REQUIREMENTS, where) ?? [];
    SetMetadata(SALES_CRM_REQUIREMENTS, [...existing, requirement])(target, key as any, descriptor as any);
  };
}

/**
 * Every Sales CRM route runs through this guard. It evaluates the entitlement
 * once per request from the database (never from the JWT or the frontend), so
 * an admin change applies on the very next call, and attaches the snapshot for
 * record scoping downstream.
 */
@Injectable()
export class SalesCrmAccessGuard implements CanActivate {
  constructor(private readonly reflector: Reflector, private readonly authz: SalesCrmAuthorizationService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const user = request.user;
    if (!user?.id) throw new ForbiddenException({ code: SALES_CRM_ERROR.ACCESS_DENIED, message: 'Sales CRM access is required' });
    const required = mergeRequirements(this.reflector, context);
    const entitlement: SalesCrmEntitlement = await this.authz.snapshot(user.id);
    request[SALES_CRM_ENTITLEMENT_KEY] = entitlement;
    user[SALES_CRM_ENTITLEMENT_KEY] = entitlement;

    if (required.admin) {
      if (!['ADMIN', 'SUPER_ADMIN'].includes(user?.role?.name) || !entitlement.actions.includes('crm.access.admin')) {
        throw new ForbiddenException({ code: SALES_CRM_ERROR.ADMIN_REQUIRED, message: 'Only Admin and Super Admin can manage Sales CRM access' });
      }
      return true;
    }

    if (!entitlement.hasWorkspaceAccess) {
      const code = entitlement.status === 'SCHEDULED' ? SALES_CRM_ERROR.ACCESS_SCHEDULED
        : entitlement.status === 'EXPIRED' ? SALES_CRM_ERROR.ACCESS_EXPIRED
        : SALES_CRM_ERROR.ACCESS_DENIED;
      throw new ForbiddenException({ code, status: entitlement.status, message: 'You do not have access to the Sales CRM workspace' });
    }
    const missingFn = required.functions!.length > 0 && !required.functions!.some((fn) => entitlement.functions.includes(fn));
    if (missingFn) {
      throw new ForbiddenException({ code: SALES_CRM_ERROR.FUNCTION_REQUIRED, message: 'Your Sales CRM functions do not include this area' });
    }
    const missingAction = required.actions!.find((action) => !entitlement.actions.includes(action));
    if (missingAction) {
      throw new ForbiddenException({ code: SALES_CRM_ERROR.ACTION_REQUIRED, action: missingAction, message: 'You do not have permission to perform this Sales CRM action' });
    }
    return true;
  }
}

/** Class-level: authenticated + Sales CRM workspace access. */
export function RequireSalesCrmAccess() {
  // The interceptor applies the one CRM person-name rule (display name, else the Apex name) to every response of the controller.
  return applyDecorators(UseGuards(JwtAuthGuard, SalesCrmAccessGuard), UseInterceptors(SalesCrmPersonNameInterceptor), appendRequirement({ workspace: true }));
}

/** At least one of the listed functions. */
export function RequireSalesCrmFunction(...functions: SalesCrmFunctionId[]) {
  return appendRequirement({ workspace: true, functions });
}

/** All of the listed typed actions. */
export function RequireSalesCrmAction(...actions: SalesCrmAction[]) {
  return appendRequirement({ workspace: true, actions });
}

/** Sales CRM access administration: Apex ADMIN / SUPER_ADMIN only. */
export function SalesCrmAdmin() {
  return applyDecorators(UseGuards(JwtAuthGuard, SalesCrmAccessGuard), appendRequirement({ admin: true }));
}

export function entitlementFrom(request: any): SalesCrmEntitlement | undefined {
  return request?.[SALES_CRM_ENTITLEMENT_KEY] ?? request?.user?.[SALES_CRM_ENTITLEMENT_KEY];
}
