import { ForbiddenException } from '@nestjs/common';
import { AccessPolicyService } from '../../src/common/services/access-policy.service';
import { TrainerAccessPolicy } from '../../src/modules/business/sales-crm/trainers/trainer-access.policy';
import { TrainersService } from '../../src/modules/business/sales-crm/trainers/trainers.service';

export const T0 = new Date('2026-11-05T10:00:00.000Z');

/** A trainer row as Prisma returns it with the includes the service asks for. */
export function trainerRow(over: Record<string, any> = {}) {
  return {
    id: 't1', firstName: 'Ravi', lastName: 'Kumar', email: 'ravi@trainers.test', phone: '+91 90000 00010', normalizedPhone: '919000000010', status: 'Active', trainerCode: null,
    availability: 'AVAILABLE', location: 'Pune', technologies: ['Java', 'Spring'], trainingTopics: ['Microservices'], certifications: [], education: 'B.Tech',
    experienceYears: 8, trainingExperienceYears: 5, dailyRate: { toString: () => '15000.00' }, deliveryModes: ['Online'], preferredLocations: [], availableFrom: null, previousClients: [],
    ownerId: 'owner1', owner: { id: 'owner1', name: 'Omar Owner' }, archivedAt: null, createdAt: T0, updatedAt: T0,
    clients: [], activities: [], feedback: [], documents: [],
    ...over,
  };
}

export interface TrainerHarnessOptions {
  trainer?: Record<string, any> | null;
  inScope?: boolean;
  lockedUpdatedAt?: Date | null;
  lockedArchivedAt?: Date | null;
  duplicates?: { email?: boolean; phone?: boolean };
  ratings?: { trainerId: string; avg: number; count: number }[];
}

/** A TrainersService over a recording Prisma double. `calls` lists the writes and locks in the order they happened. */
export function buildTrainers(options: TrainerHarnessOptions = {}) {
  const calls: string[] = [];
  const row = options.trainer === undefined ? trainerRow() : options.trainer;
  const updated = row ? trainerRow({ ...row, updatedAt: new Date(T0.getTime() + 1000) }) : null;
  const trainerDelegate = {
    findMany: jest.fn(async (..._a: any[]) => (row ? [row] : [])),
    count: jest.fn(async (..._a: any[]) => (row ? 1 : 0)),
    findFirst: jest.fn(async (args: any) => {
      if (args?.where?.email) return options.duplicates?.email ? { id: 'other' } : null;
      if (args?.where?.normalizedPhone) return options.duplicates?.phone ? { id: 'other' } : null;
      return row;
    }),
    findUniqueOrThrow: jest.fn(async (..._a: any[]) => updated ?? row),
    create: jest.fn(async ({ data }: any) => { calls.push('trainer.create'); return trainerRow({ ...data, id: 'new1', owner: { id: data.ownerId, name: 'Creator' }, createdAt: T0, updatedAt: T0, dailyRate: data.dailyRate === undefined ? null : { toString: () => String(data.dailyRate) } }); }),
    update: jest.fn(async (..._a: any[]) => { calls.push('trainer.update'); return updated; }),
  };
  const feedbackDelegate = {
    aggregate: jest.fn(async (..._a: any[]) => ({ _avg: { rating: 4.5 } })),
    groupBy: jest.fn(async (..._a: any[]) => (options.ratings ?? [{ trainerId: 't1', avg: 4, count: 3 }]).map((r) => ({ trainerId: r.trainerId, _avg: { rating: r.avg }, _count: { _all: r.count } }))),
  };
  const prisma: any = {
    salesCrmTrainer: trainerDelegate,
    salesCrmTrainerFeedback: feedbackDelegate,
    $queryRaw: jest.fn(async (..._a: any[]) => {
      calls.push('lock');
      if (options.lockedUpdatedAt === null || !row) return [];
      return [{ id: row.id, updatedAt: options.lockedUpdatedAt ?? row.updatedAt, archivedAt: options.lockedArchivedAt ?? null }];
    }),
    $transaction: jest.fn(async (callback: any) => callback(prisma)),
  };
  const access: any = {
    buildMasterMutationCheck: jest.fn(async (..._a: any[]) => {
      if (options.inScope === false) throw new ForbiddenException('This record is outside your Sales CRM scope');
    }),
  };
  const accessPolicy = new AccessPolicyService(prisma);
  const policy = new TrainerAccessPolicy(access, accessPolicy);
  const events: any = {
    record: jest.fn(async (_tx: any, input: any) => { calls.push(`event:${input.eventType}`); return []; }),
    deliverAfterCommit: jest.fn(),
  };
  const requirements: any = {
    listForTrainer: jest.fn(async (..._a: any[]) => ({ items: [], total: 0, page: 1, pageSize: 5 })),
  };
  const service = new TrainersService(prisma, policy, events, requirements);
  return { service, prisma, access, policy, events, requirements, calls, trainerDelegate, feedbackDelegate, row, updated };
}
