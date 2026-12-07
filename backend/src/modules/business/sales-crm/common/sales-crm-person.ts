import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';

/**
 * Sales CRM person identity: ONE rule, applied on the server, so every CRM client receives the same name.
 *
 *   name shown in the CRM = SalesCrmMember.displayName when set, otherwise the canonical Apex user name.
 *
 * It is presentation only: the Apex name is never changed, and nothing here (or the membership `roleLabel`) is ever read for
 * authority. A name with no mapped user id (historical free text) is left exactly as stored.
 *
 * Use CRM_PERSON wherever a CRM response includes a user. SalesCrmPersonNameInterceptor (attached by RequireSalesCrmAccess to
 * every CRM controller) then rewrites `name` and removes the helper field before the response leaves the server.
 */
export const CRM_PERSON_FIELDS = { id: true, name: true, salesCrmMember: { select: { displayName: true } } } as const;
export const CRM_PERSON = { select: CRM_PERSON_FIELDS } as const;

export interface CrmNamed { name?: string | null; salesCrmMember?: { displayName?: string | null } | null }

/** The one name rule. */
export function crmDisplayName(user: CrmNamed | null | undefined): string | null {
  if (!user) return null;
  const custom = typeof user.salesCrmMember?.displayName === 'string' ? user.salesCrmMember.displayName.trim() : '';
  if (custom) return custom;
  return typeof user.name === 'string' ? user.name : null;
}

const isPlain = (value: unknown): value is Record<string, unknown> => {
  if (value === null || typeof value !== 'object') return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
};

/**
 * Rewrites every plain object that carries the `salesCrmMember` helper: `name` becomes the CRM name and the helper field is
 * removed. Dates, Decimals, Buffers and other class instances are left alone. Returns the same structure.
 */
export function applyCrmNames<T>(value: T): T {
  if (Array.isArray(value)) { for (let i = 0; i < value.length; i++) value[i] = applyCrmNames(value[i]); return value; }
  if (!isPlain(value)) return value;
  const record = value as Record<string, unknown>;
  if (Object.prototype.hasOwnProperty.call(record, 'salesCrmMember')) {
    const resolved = crmDisplayName(record as CrmNamed);
    if ('name' in record && resolved !== null) record.name = resolved;
    delete record.salesCrmMember;
  }
  for (const key of Object.keys(record)) record[key] = applyCrmNames(record[key]);
  return value;
}

@Injectable()
export class SalesCrmPersonNameInterceptor implements NestInterceptor {
  intercept(_context: ExecutionContext, next: CallHandler): Observable<unknown> {
    return next.handle().pipe(map((body) => applyCrmNames(body)));
  }
}
