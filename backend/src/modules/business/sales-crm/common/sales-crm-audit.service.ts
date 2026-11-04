import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../../prisma/prisma.service';

const SECRET_KEYS = /password|secret|token|authorization|cookie|api[-_]?key/i;

function sanitize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sanitize);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).map(([key, child]) => [
      key,
      SECRET_KEYS.test(key) ? '[REDACTED]' : sanitize(child),
    ]),
  );
}

export interface SalesCrmAuditInput {
  actorId: string;
  action: string;
  entityType: string;
  entityId?: string | null;
  before?: unknown;
  after?: unknown;
  metadata?: unknown;
}

@Injectable()
export class SalesCrmAuditService {
  constructor(private readonly prisma: PrismaService) {}

  async record(input: SalesCrmAuditInput, tx?: Prisma.TransactionClient) {
    if (!input.actorId) throw new BadRequestException('Apex actor is required for a new Sales CRM audit event');
    const db: any = tx ?? this.prisma;
    return db.activityLog.create({
      data: {
        userId: input.actorId,
        action: input.action,
        entityType: input.entityType,
        entityId: input.entityId ?? null,
        details: sanitize({ before: input.before, after: input.after, metadata: input.metadata }) as Prisma.InputJsonValue,
      },
    });
  }
}
