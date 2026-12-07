import { ConflictException, Injectable } from '@nestjs/common';
import { createHash } from 'crypto';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../../prisma/prisma.service';
import { SALES_CRM_ERROR } from './sales-crm-errors';

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.entries(value as Record<string, unknown>)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, child]) => `${JSON.stringify(key)}:${canonical(child)}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

@Injectable()
export class SalesCrmIdempotencyService {
  constructor(private readonly prisma: PrismaService) {}

  fingerprint(payload: unknown) {
    return createHash('sha256').update(canonical(payload)).digest('hex');
  }

  /**
   * Claims a mutation key in the caller's transaction. `responseHash` is the
   * existing Schema-A column name; it stores the canonical request fingerprint
   * so the same key cannot be reused for different work. A replaying caller
   * loads and returns the already-created aggregate.
   */
  async claim(scope: string, key: string, payload: unknown, tx?: Prisma.TransactionClient): Promise<{ replay: boolean; fingerprint: string }> {
    const db: any = tx ?? this.prisma;
    const fingerprint = this.fingerprint(payload);
    const existing = await db.salesCrmIdempotencyKey.findUnique({ where: { key } });
    if (existing) {
      if (existing.scope !== scope || existing.responseHash !== fingerprint) {
        throw new ConflictException({ code: SALES_CRM_ERROR.IDEMPOTENCY_CONFLICT, message: 'This idempotency key was already used for different Sales CRM work.' });
      }
      return { replay: true, fingerprint };
    }
    try {
      await db.salesCrmIdempotencyKey.create({ data: { key, scope, responseHash: fingerprint } });
      return { replay: false, fingerprint };
    } catch (error: any) {
      if (error?.code !== 'P2002') throw error;
      const raced = await db.salesCrmIdempotencyKey.findUnique({ where: { key } });
      if (!raced || raced.scope !== scope || raced.responseHash !== fingerprint) {
        throw new ConflictException({ code: SALES_CRM_ERROR.IDEMPOTENCY_CONFLICT, message: 'This idempotency key was already used for different Sales CRM work.' });
      }
      return { replay: true, fingerprint };
    }
  }
}
