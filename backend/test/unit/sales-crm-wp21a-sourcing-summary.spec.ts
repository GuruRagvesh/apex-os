import { delayedSourcingWhere, SourcingService } from '../../src/modules/business/sales-crm/sourcing/sourcing.service';

const NOW = new Date('2026-11-19T12:00:00.000Z');
const CUTOFF = new Date('2026-11-16T12:00:00.000Z');

const row = (id: string, lastProgress: string) => ({
  id, title: `Requirement ${id}`, code: id, priority: 'High', status: 'Pending', origin: 'SOURCING', sourcingState: 'SOURCING_MANAGED',
  createdAt: new Date('2026-11-10T09:00:00.000Z'), updatedAt: new Date('2026-11-10T09:00:00.000Z'), transferredAt: null,
  lead: null, client: null, poc: null, owner: null, sourcingLead: null, createdBy: null,
  trainerMappings: [], activities: [{ occurredAt: new Date(lastProgress) }], documents: [],
});

describe('WP-21A sourcing summary and delayed formula', () => {
  afterEach(() => jest.restoreAllMocks());

  it('defines delayed as no progress for three days and not from the training date', () => {
    expect(delayedSourcingWhere(CUTOFF)).toEqual({
      createdAt: { lt: CUTOFF },
      activities: { none: { occurredAt: { gte: CUTOFF } } },
      trainerMappings: { none: { status: 'APPROVED' } },
    });
    expect(delayedSourcingWhere(CUTOFF)).not.toHaveProperty('trainingStartDate');
  });

  it('returns scoped requirement/profile figures and uses the same cutoff for rows and the delayed view', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(NOW.getTime());
    const prisma = {
      requirement: {
        findMany: jest.fn().mockResolvedValue([row('recent', '2026-11-18T09:00:00.000Z'), row('delayed', '2026-11-15T09:00:00.000Z')]),
        count: jest.fn().mockResolvedValueOnce(2).mockResolvedValueOnce(7).mockResolvedValueOnce(5),
      },
      salesCrmRequirementTrainer: { count: jest.fn().mockResolvedValueOnce(11).mockResolvedValueOnce(3) },
    };
    const policy = {
      viewWhere: jest.fn().mockResolvedValue({ ownerId: 'u1' }),
      canSeeBudget: jest.fn().mockReturnValue(false),
      canSeeTrainerRates: jest.fn().mockReturnValue(false),
    };
    const service = new SourcingService(prisma as any, policy as any, {} as any, {} as any, {} as any, {} as any);

    const result = await service.queue({ view: 'delayed', page: 1, pageSize: 25 } as any, { id: 'u1' });

    expect(result.summary).toEqual({ unsourcedRequirements: 7, profilesUnderReview: 11, approvedProfiles: 3, delayedRequirements: 5 });
    expect(result.items.map((item: any) => ({ id: item.id, delayed: item.isDelayed }))).toEqual([{ id: 'recent', delayed: false }, { id: 'delayed', delayed: true }]);
    const rowWhere = prisma.requirement.findMany.mock.calls[0][0].where;
    expect(JSON.stringify(rowWhere)).toContain('occurredAt');
    expect(JSON.stringify(rowWhere)).not.toContain('trainingStartDate');
    for (const call of [...prisma.requirement.count.mock.calls.slice(1), ...prisma.salesCrmRequirementTrainer.count.mock.calls]) {
      expect(JSON.stringify(call[0].where)).toContain('ownerId');
    }
  });
});
