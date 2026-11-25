import { BadRequestException, ConflictException } from '@nestjs/common';
import { SALES_CRM_ERROR } from './sales-crm-errors';

/**
 * Helpers shared by the Clients and Trainers modules: what the caller's entitlement allows, who may see
 * commercial values, field redaction and the stale-edit guard. They read entitlement actions and relationships
 * (owner), never a role name; "Admin / Super Admin" arrives as a boolean the calling service computed with
 * `AccessPolicyService.isAdmin`.
 */

/** What the server tells the browser it may offer for one record (the frontend never decides this). */
export interface RecordAccess {
  canEdit: boolean;
}

/** The Sales CRM actions on the request user, as the access guard left them. */
export function userActions(user: any): readonly string[] {
  const actions = user?.salesCrmEntitlement?.actions;
  return Array.isArray(actions) ? actions : [];
}

export function hasAction(user: any, action: string): boolean {
  return userActions(user).includes(action);
}

export function isRecordOwner(user: any, ownerId: string | null | undefined): boolean {
  return Boolean(user?.id) && Boolean(ownerId) && user.id === ownerId;
}

/** Client `paymentTerms` and `logisticsValue` (D13-3): `clients.manage`, the record owner, Admin / Super Admin. */
export function canSeeClientCommercial(user: any, ownerId: string | null | undefined, isAdmin: boolean): boolean {
  return isAdmin || hasAction(user, 'clients.manage') || isRecordOwner(user, ownerId);
}

/** Trainer `dailyRate` and any trainer rate (D13-3): `sourcing.trainer_budget.view`, the trainer's owner, Admin / Super Admin. */
export function canSeeTrainerRate(user: any, ownerId: string | null | undefined, isAdmin: boolean): boolean {
  return isAdmin || hasAction(user, 'sourcing.trainer_budget.view') || isRecordOwner(user, ownerId);
}

/** A copy of `row` with the listed fields set to `null` unless `visible`. Never mutates the input. */
export function redactFields<T extends Record<string, any>>(row: T, fields: readonly (keyof T)[], visible: boolean): T {
  if (visible) return row;
  const copy: Record<string, any> = { ...row };
  for (const field of fields) if (field in copy) copy[field as string] = null;
  return copy as T;
}

/**
 * Parses the `expectedUpdatedAt` an editor sends back (the `updatedAt` of the version they loaded).
 * Missing or unparseable is a 400: the field is required on every client and trainer PATCH (D13-16).
 */
export function parseExpectedUpdatedAt(value: unknown): Date {
  if (typeof value !== 'string' || !value.trim()) throw new BadRequestException('expectedUpdatedAt is required');
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) throw new BadRequestException('expectedUpdatedAt must be an ISO date-time');
  return parsed;
}

/**
 * The stale-edit guard. Call it inside the update transaction, after the row lock, before any write:
 * if the stored `updatedAt` is not the version the editor loaded the request is a 409 and nothing is written.
 * Comparison is on the millisecond, the precision Prisma reads and writes.
 */
export function assertNotStale(expectedUpdatedAt: Date, stored: Date | string): void {
  const current = stored instanceof Date ? stored : new Date(stored);
  if (current.getTime() !== expectedUpdatedAt.getTime()) {
    throw new ConflictException({
      code: SALES_CRM_ERROR.STALE_RECORD,
      message: 'This record was changed by someone else. Reload the record and apply your change again.',
    });
  }
}
