import { ForbiddenException } from '@nestjs/common';
import { AccessPolicyService } from '../../src/common/services/access-policy.service';
import { ClientAccessPolicy } from '../../src/modules/business/sales-crm/clients/client-access.policy';
import { ClientsService } from '../../src/modules/business/sales-crm/clients/clients.service';

export const T0 = new Date('2026-11-05T10:00:00.000Z');

/** A client row as Prisma returns it with the includes the service asks for. */
export function clientRow(over: Record<string, any> = {}) {
  return {
    id: 'c1', companyName: 'Acme Corp', normalizedCompanyName: 'acme corp', industry: 'IT', classification: 'Enterprise', status: 'Active',
    paymentTerms: 'Net 30', website: 'https://acme.test', operatingLocations: ['Pune', 'Mumbai'], city: 'Pune', country: 'India', gst: null, clientCode: null,
    empanelledAt: new Date('2026-01-01'), logisticsValue: { toString: () => '12500.00' }, ownerId: 'owner1', owner: { id: 'owner1', name: 'Omar Owner' },
    archivedAt: null, createdAt: T0, updatedAt: T0,
    contacts: [{ id: 'k1', firstName: 'Asha', lastName: 'Rix', email: 'asha@acme.test', phone: '+919000000001', designation: 'Head of L&D', isPrimary: true, isDecisionMaker: true }],
    trainers: [], activities: [], followups: [], notes: [], _count: { trainers: 2 },
    ...over,
  };
}

export interface ClientHarnessOptions {
  client?: Record<string, any> | null;
  /** The scope rule: false makes the mutation check throw a 403 like the real one. */
  inScope?: boolean;
  lockedUpdatedAt?: Date | null;
  lockedArchivedAt?: Date | null;
  primary?: Record<string, any> | null;
  duplicates?: { company?: boolean; email?: boolean; phone?: boolean };
}

/** A ClientsService over a recording Prisma double. `calls` lists the writes and locks in the order they happened. */
export function buildClients(options: ClientHarnessOptions = {}) {
  const calls: string[] = [];
  const row = options.client === undefined ? clientRow() : options.client;
  const updated = row ? clientRow({ ...row, updatedAt: new Date(T0.getTime() + 1000) }) : null;
  const clientDelegate = {
    findMany: jest.fn(async (..._a: any[]) => (row ? [row] : [])),
    count: jest.fn(async (..._a: any[]) => (row ? 1 : 0)),
    findFirst: jest.fn(async (args: any) => {
      if (args?.where?.normalizedCompanyName) return options.duplicates?.company ? { id: 'other' } : null;
      return row;
    }),
    findUniqueOrThrow: jest.fn(async (..._a: any[]) => updated ?? row),
    create: jest.fn(async ({ data }: any) => { calls.push('client.create'); return clientRow({ ...data, id: 'new1', contacts: [{ id: 'k9', ...(data.contacts?.create ?? {}) }], owner: { id: data.ownerId, name: 'Creator' }, createdAt: T0, updatedAt: T0, logisticsValue: data.logisticsValue === undefined ? null : { toString: () => String(data.logisticsValue) } }); }),
    update: jest.fn(async (..._a: any[]) => { calls.push('client.update'); return updated; }),
  };
  const contactDelegate = {
    findMany: jest.fn(async (..._a: any[]) => (row ? row.contacts : [])),
    findFirst: jest.fn(async (args: any) => {
      if (args?.where?.email) return options.duplicates?.email ? { id: 'other' } : null;
      if (args?.where?.normalizedPhone) return options.duplicates?.phone ? { id: 'other' } : null;
      return options.primary === undefined ? { id: 'k1', firstName: 'Asha', lastName: 'Rix' } : options.primary;
    }),
    update: jest.fn(async (..._a: any[]) => { calls.push('contact.update'); return {}; }),
    create: jest.fn(async (..._a: any[]) => { calls.push('contact.create'); return {}; }),
  };
  const prisma: any = {
    salesCrmClient: clientDelegate,
    salesCrmContact: contactDelegate,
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
  const policy = new ClientAccessPolicy(access, accessPolicy);
  const events: any = {
    record: jest.fn(async (_tx: any, input: any) => { calls.push(`event:${input.eventType}`); return []; }),
    deliverAfterCommit: jest.fn(),
  };
  const requirements: any = {
    listForClient: jest.fn(async (..._a: any[]) => ({ items: [], total: 0, page: 1, pageSize: 5 })),
    countsForClients: jest.fn(async (_actor: any, ids: string[]) => Object.fromEntries(ids.map((id) => [id, 2]))),
    summary: jest.fn(async (..._a: any[]) => ({ totalRequirements: 7, repeatClients: 1 })),
  };
  const service = new ClientsService(prisma, policy, events, requirements);
  return { service, prisma, access, policy, events, requirements, calls, clientDelegate, contactDelegate, row, updated };
}
