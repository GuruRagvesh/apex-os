/**
 * WP-21A Slice 4: the familiar sourcing figures and delayed filter against disposable PostgreSQL.
 * The scope predicate is deliberately narrower than the seeded data, and Delayed is driven by recent progress rather
 * than the training date. No provider, shared database or external service is used.
 */
import { PrismaService } from '../../src/prisma/prisma.service';
import { SourcingService } from '../../src/modules/business/sales-crm/sourcing/sourcing.service';
import { assertIsolatedDatabase, assertServerIdentity } from './db-guard';

const ACTOR = { id: 'u-wp21a' };
const OLD = new Date('2026-11-10T09:00:00.000Z');
const RECENT = new Date(Date.now() - 24 * 60 * 60 * 1000);

describe('WP-21A sourcing summary (PostgreSQL)', () => {
  let prisma: PrismaService;
  let service: SourcingService;
  const scopedIds = ['req-unsourced-old', 'req-unsourced-recent', 'req-review', 'req-approved'];

  beforeAll(async () => {
    assertIsolatedDatabase();
    prisma = new PrismaService();
    await prisma.$connect();
    await assertServerIdentity(prisma as any);
    await prisma.$executeRawUnsafe(`
      TRUNCATE TABLE
        sales_crm_requirement_trainers,
        sales_crm_requirement_activities,
        sales_requirements,
        sales_crm_trainers
      RESTART IDENTITY CASCADE
    `);

    await prisma.salesCrmTrainer.createMany({ data: [
      { id: 'trainer-review', firstName: 'Review', lastName: 'Trainer', email: 'review@integration.invalid' },
      { id: 'trainer-approved', firstName: 'Approved', lastName: 'Trainer', email: 'approved@integration.invalid' },
    ] });
    await prisma.requirement.createMany({ data: [
      { id: 'req-unsourced-old', title: 'Old unsourced', origin: 'SOURCING', sourcingState: 'SOURCING_MANAGED', createdAt: OLD },
      { id: 'req-unsourced-recent', title: 'Recent unsourced', origin: 'SOURCING', sourcingState: 'SOURCING_MANAGED', createdAt: RECENT },
      { id: 'req-review', title: 'Under review', origin: 'SOURCING', sourcingState: 'SOURCING_MANAGED', createdAt: OLD },
      { id: 'req-approved', title: 'Approved', origin: 'SOURCING', sourcingState: 'SOURCING_MANAGED', createdAt: OLD },
      { id: 'req-outside-scope', title: 'Outside scope', origin: 'SOURCING', sourcingState: 'SOURCING_MANAGED', createdAt: OLD },
    ] });
    await prisma.salesCrmRequirementTrainer.createMany({ data: [
      { requirementId: 'req-review', trainerId: 'trainer-review', status: 'REVIEWING' },
      { requirementId: 'req-approved', trainerId: 'trainer-approved', status: 'APPROVED' },
    ] });
    await prisma.salesCrmRequirementActivity.create({
      data: { requirementId: 'req-review', activityType: 'TRAINER_SELECTED', comment: 'Recent progress', occurredAt: RECENT, legacyCreatedById: 'legacy-wp21a-actor' },
    });

    const policy = {
      viewWhere: jest.fn().mockResolvedValue({ id: { in: scopedIds } }),
      canSeeBudget: jest.fn().mockReturnValue(false),
      canSeeTrainerRates: jest.fn().mockReturnValue(false),
    };
    service = new SourcingService(prisma, policy as any, {} as any, {} as any, {} as any, {} as any);
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  it('returns scoped figures and classifies only the old no-progress requirement as delayed', async () => {
    const result = await service.queue({ view: 'all', page: 1, pageSize: 25 } as any, ACTOR);

    expect(result.summary).toEqual({
      unsourcedRequirements: 2,
      profilesUnderReview: 1,
      approvedProfiles: 1,
      delayedRequirements: 1,
    });
    expect(result.total).toBe(4);
    expect(result.items.find((item: any) => item.id === 'req-unsourced-old')?.isDelayed).toBe(true);
    expect(result.items.find((item: any) => item.id === 'req-unsourced-recent')?.isDelayed).toBe(false);
    expect(result.items.find((item: any) => item.id === 'req-review')?.isDelayed).toBe(false);
    expect(result.items.find((item: any) => item.id === 'req-approved')?.sourcingStatus).toBe('Approved');
    expect(result.items.some((item: any) => item.id === 'req-outside-scope')).toBe(false);
  });

  it('uses the same formula for the Delayed figure and Delayed queue', async () => {
    const result = await service.queue({ view: 'delayed', page: 1, pageSize: 25 } as any, ACTOR);
    expect(result.summary.delayedRequirements).toBe(1);
    expect(result.items.map((item: any) => item.id)).toEqual(['req-unsourced-old']);
  });
});
