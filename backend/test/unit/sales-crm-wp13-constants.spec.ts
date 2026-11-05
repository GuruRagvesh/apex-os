import { readFileSync } from 'fs';
import { join } from 'path';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { AccessPolicyService } from '../../src/common/services/access-policy.service';
import { SALES_CRM_ERROR } from '../../src/modules/business/sales-crm/common/sales-crm-errors';
import { SALES_CRM_LIFECYCLE_EVENTS } from '../../src/modules/business/sales-crm/common/sales-crm-lifecycle-events';
import { assertNotStale, canSeeClientCommercial, canSeeTrainerRate, hasAction, isRecordOwner, parseExpectedUpdatedAt, redactFields, userActions } from '../../src/modules/business/sales-crm/common/sales-crm-record-access';
import { SalesCrmRequirementReadDefaultProvider } from '../../src/modules/business/sales-crm/common/sales-crm-requirement-read.default-provider';
import { CLIENT_ACTIVITY_TYPES, CLIENT_COMMERCIAL_FIELDS, CLIENT_FOLLOWUP_STATUSES, CLIENT_NOTE_VISIBILITIES } from '../../src/modules/business/sales-crm/clients/clients.constants';
import { RESTRICTED_TRAINER_DOCUMENT_TYPES, TRAINER_AVAILABILITIES, TRAINER_COMMERCIAL_FIELDS, TRAINER_DOCUMENT_TYPES } from '../../src/modules/business/sales-crm/trainers/trainers.constants';
import { admin, crmUser } from '../helpers/sales-crm-wp09-fixtures';

const root = join(__dirname, '../../src/modules/business/sales-crm');

describe('WP-13 constants and error contract', () => {
  it('trainer availability values are exactly the schema enum', () => {
    const schema = readFileSync(join(__dirname, '../../prisma/schema.prisma'), 'utf8');
    const block = schema.match(/enum SalesCrmTrainerAvailability \{([^}]*)\}/)?.[1] ?? '';
    const values = block.split(/\s+/).map((v) => v.trim()).filter(Boolean);
    expect([...TRAINER_AVAILABILITIES]).toEqual(values);
  });

  it('keeps the source vocabularies', () => {
    expect([...CLIENT_ACTIVITY_TYPES]).toEqual(['CALL', 'EMAIL', 'MEETING', 'NOTE']);
    expect([...CLIENT_NOTE_VISIBILITIES]).toEqual(['OWNER', 'ALL_AUTHORIZED_USERS']);
    expect([...CLIENT_FOLLOWUP_STATUSES]).toEqual(['Pending', 'Completed']); // no Cancelled
    expect([...TRAINER_DOCUMENT_TYPES]).toEqual(['RESUME', 'CONTRACT', 'CERTIFICATE', 'IDENTITY', 'OTHER']);
    expect([...RESTRICTED_TRAINER_DOCUMENT_TYPES].sort()).toEqual(['CONTRACT', 'IDENTITY']);
    expect([...CLIENT_COMMERCIAL_FIELDS]).toEqual(['paymentTerms', 'logisticsValue']);
    expect([...TRAINER_COMMERCIAL_FIELDS]).toEqual(['dailyRate']);
  });

  it('has the stale-record error code', () => {
    expect(SALES_CRM_ERROR.STALE_RECORD).toBe('SALES_CRM_STALE_RECORD');
  });

  it('records the four new client and trainer events as audit-only (no admin or stakeholder notification)', () => {
    for (const code of ['client.note.created', 'client.followup.created', 'client.followup.completed', 'trainer.feedback.created'] as const) {
      expect(SALES_CRM_LIFECYCLE_EVENTS[code]).toMatchObject({ code, notifyAdmins: false, notifyStakeholders: false });
    }
    for (const code of ['client.created', 'client.updated', 'client.activity.created', 'trainer.created', 'trainer.updated', 'trainer.activity.created', 'trainer.document.registered'] as const) {
      expect(SALES_CRM_LIFECYCLE_EVENTS[code].notifyStakeholders).toBe(false);
    }
  });
});

describe('WP-13 access and redaction helpers', () => {
  const owner = crmUser('owner', { actions: ['clients.view'] });
  const manager = crmUser('mgr', { actions: ['clients.view', 'clients.manage'] });
  const viewer = crmUser('viewer', { actions: ['clients.view', 'trainers.view'] });
  const budget = crmUser('budget', { actions: ['trainers.view', 'sourcing.trainer_budget.view'] });

  it('reads actions from the entitlement and tolerates a missing one', () => {
    expect(userActions(manager)).toContain('clients.manage');
    expect(userActions({ id: 'x' })).toEqual([]);
    expect(userActions(null)).toEqual([]);
    expect(hasAction(manager, 'clients.manage')).toBe(true);
    expect(hasAction(viewer, 'clients.manage')).toBe(false);
  });

  it('isRecordOwner needs a real id on both sides', () => {
    expect(isRecordOwner(owner, 'owner')).toBe(true);
    expect(isRecordOwner(owner, 'someone')).toBe(false);
    expect(isRecordOwner(owner, null)).toBe(false);
    expect(isRecordOwner({ id: undefined }, undefined)).toBe(false);
  });

  it('client commercial values: clients.manage, the owner, or an administrator; a plain viewer does not', () => {
    expect(canSeeClientCommercial(manager, 'someone', false)).toBe(true);
    expect(canSeeClientCommercial(owner, 'owner', false)).toBe(true);
    expect(canSeeClientCommercial(viewer, 'someone', true)).toBe(true);
    expect(canSeeClientCommercial(viewer, 'someone', false)).toBe(false);
    expect(canSeeClientCommercial(viewer, null, false)).toBe(false); // ownerless record: no owner bypass
  });

  it('trainer rates: sourcing.trainer_budget.view, the owner, or an administrator; clients.manage is not enough', () => {
    expect(canSeeTrainerRate(budget, 'someone', false)).toBe(true);
    expect(canSeeTrainerRate(viewer, 'viewer', false)).toBe(true);
    expect(canSeeTrainerRate(viewer, 'someone', true)).toBe(true);
    expect(canSeeTrainerRate(viewer, 'someone', false)).toBe(false);
    expect(canSeeTrainerRate(manager, 'someone', false)).toBe(false);
  });

  it('redactFields nulls the listed fields without touching the input or other fields', () => {
    const row = { id: 'c1', paymentTerms: 'Net 30', logisticsValue: '1000.00', name: 'Acme' };
    const hidden = redactFields(row, ['paymentTerms', 'logisticsValue'], false);
    expect(hidden).toEqual({ id: 'c1', paymentTerms: null, logisticsValue: null, name: 'Acme' });
    expect(row.paymentTerms).toBe('Net 30');
    expect(redactFields(row, ['paymentTerms', 'logisticsValue'], true)).toBe(row);
    expect(redactFields({ id: 'x' } as any, ['paymentTerms'] as any, false)).toEqual({ id: 'x' }); // absent fields stay absent
  });

  describe('stale-edit guard', () => {
    it('requires an ISO expectedUpdatedAt (400)', () => {
      expect(() => parseExpectedUpdatedAt(undefined)).toThrow(BadRequestException);
      expect(() => parseExpectedUpdatedAt('')).toThrow(BadRequestException);
      expect(() => parseExpectedUpdatedAt('not a date')).toThrow(BadRequestException);
      expect(() => parseExpectedUpdatedAt(12345)).toThrow(BadRequestException);
      expect(parseExpectedUpdatedAt('2026-11-05T10:00:00.123Z').getTime()).toBe(Date.parse('2026-11-05T10:00:00.123Z'));
    });

    it('passes when the stored time is the loaded time', () => {
      const stored = new Date('2026-11-05T10:00:00.123Z');
      expect(() => assertNotStale(new Date('2026-11-05T10:00:00.123Z'), stored)).not.toThrow();
      expect(() => assertNotStale(parseExpectedUpdatedAt(stored.toISOString()), stored.toISOString())).not.toThrow();
    });

    it('is a 409 SALES_CRM_STALE_RECORD for any other time, even one millisecond away', () => {
      const stored = new Date('2026-11-05T10:00:00.124Z');
      try {
        assertNotStale(new Date('2026-11-05T10:00:00.123Z'), stored);
        throw new Error('did not throw');
      } catch (error: any) {
        expect(error).toBeInstanceOf(ConflictException);
        expect(error.getResponse()).toMatchObject({ code: 'SALES_CRM_STALE_RECORD' });
      }
    });
  });
});

describe('WP-13 default requirement read provider (interim, until WP-12)', () => {
  const rows = [{ id: 'r1', code: 'REQ-1', title: 'Java batch', status: 'Requirement Received', clientId: 'c1', ownerId: 'u1', createdAt: new Date('2026-11-01'), client: { companyName: 'Acme' }, owner: { name: 'Omar' } }];
  function build() {
    const prisma: any = {
      requirement: { findMany: jest.fn(async () => rows), count: jest.fn(async () => 1), groupBy: jest.fn(async () => [{ clientId: 'c1', _count: { _all: 3 } }]) },
      salesCrmRequirementTrainer: { findMany: jest.fn(async () => [{ status: 'SELECTED', requirement: rows[0] }]), count: jest.fn(async () => 1) },
    };
    return { prisma, provider: new SalesCrmRequirementReadDefaultProvider(prisma, new AccessPolicyService(prisma)) };
  }
  const ownerUser = crmUser('u1', { role: 'EMPLOYEE' });

  it('limits a non-administrator to requirements they own', async () => {
    const { prisma, provider } = build();
    const page = await provider.listForClient('c1', ownerUser, { page: 1, pageSize: 5 });
    expect(prisma.requirement.findMany.mock.calls[0][0].where).toEqual({ clientId: 'c1', ownerId: 'u1' });
    expect(page.items[0]).toMatchObject({ id: 'r1', clientName: 'Acme', ownerName: 'Omar' });
    expect(page.items[0]).not.toHaveProperty('requirementBudget'); // no budgets or rates in this shape
  });

  it('lets an administrator see every requirement of the client', async () => {
    const { prisma, provider } = build();
    await provider.listForClient('c1', admin(), { page: 1, pageSize: 5 });
    expect(prisma.requirement.findMany.mock.calls[0][0].where).toEqual({ clientId: 'c1' });
  });

  it('applies the search term and paging', async () => {
    const { prisma, provider } = build();
    await provider.listForClient('c1', admin(), { page: 3, pageSize: 5, search: ' java ' });
    const args = prisma.requirement.findMany.mock.calls[0][0];
    expect(args.skip).toBe(10);
    expect(args.take).toBe(5);
    expect(args.where.OR[0]).toEqual({ title: { contains: 'java', mode: 'insensitive' } });
  });

  it('counts per client with zero for clients without requirements, and short-circuits on no ids', async () => {
    const { prisma, provider } = build();
    expect(await provider.countsForClients(ownerUser, ['c1', 'c2'])).toEqual({ c1: 3, c2: 0 });
    expect(prisma.requirement.groupBy.mock.calls[0][0].where).toEqual({ clientId: { in: ['c1', 'c2'] }, ownerId: 'u1' });
    prisma.requirement.groupBy.mockClear();
    expect(await provider.countsForClients(ownerUser, [])).toEqual({});
    expect(prisma.requirement.groupBy).not.toHaveBeenCalled();
  });

  it('summarises only what the actor may see', async () => {
    const { prisma, provider } = build();
    const result = await provider.summary(ownerUser);
    expect(prisma.requirement.count.mock.calls[0][0].where).toMatchObject({ ownerId: 'u1', client: { archivedAt: null } });
    expect(result).toEqual({ totalRequirements: 1, repeatClients: 1 });
  });

  it("lists a trainer's mapped requirements through the same rule and exposes the mapping state, not rates", async () => {
    const { prisma, provider } = build();
    const page = await provider.listForTrainer('t1', ownerUser, { page: 1, pageSize: 5 });
    expect(prisma.salesCrmRequirementTrainer.findMany.mock.calls[0][0].where).toEqual({ trainerId: 't1', requirement: { ownerId: 'u1' } });
    expect(page.items[0]).toMatchObject({ id: 'r1', mappingStatus: 'SELECTED' });
    expect(page.items[0]).not.toHaveProperty('approvedRate');
    expect(page.items[0]).not.toHaveProperty('proposedRate');
  });

  it('a user without an id sees nothing', async () => {
    const { prisma, provider } = build();
    await provider.listForClient('c1', { role: { name: 'EMPLOYEE' } }, { page: 1, pageSize: 5 });
    expect(prisma.requirement.findMany.mock.calls[0][0].where.ownerId).toBe('__none__');
  });
});

describe('WP-13 source contract: shared files never decide by role name and never reach into WP-12', () => {
  const files = ['common/sales-crm-normalization.ts', 'common/sales-crm-record-access.ts', 'common/sales-crm-requirement-read.port.ts', 'clients/clients.constants.ts', 'trainers/trainers.constants.ts'];
  it.each(files)('%s has no role names', (file) => {
    const source = readFileSync(join(root, file), 'utf8');
    expect(source).not.toMatch(/\.role\b|roleName|['"`](SUPER_ADMIN|ADMIN|MANAGER|TEAM_LEAD|EMPLOYEE|INTERN)['"`]/);
  });

  it('the shared helpers and the default provider do not import Requirements or Sourcing modules', () => {
    for (const file of [...files, 'common/sales-crm-requirement-read.default-provider.ts']) {
      const source = readFileSync(join(root, file), 'utf8');
      expect(source).not.toMatch(/from '\.\.\/(requirements|sourcing)\//);
    }
  });
});
