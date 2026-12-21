import { ForbiddenException } from '@nestjs/common';
import { SalesCrmProductivityTimelineController } from '../../src/modules/business/sales-crm/dashboard/sales-crm-productivity-timeline.controller';

// Productivity Timeline on the Sales CRM Dashboard (21 Dec 2026): people and data follow the Sales CRM scope, never the Apex hierarchy.
describe('Sales CRM Productivity Timeline', () => {
  const make = (scopeIds: string[]) => {
    const analytics = { scopePeople: jest.fn(async () => ({ level: 'TEAM', unrestricted: false, people: scopeIds.map((id) => ({ id, name: id })) })) };
    const timeline = { build: jest.fn(async (userId: string, month: string) => ({ person: { id: userId }, month })) };
    const prisma = { user: { findMany: jest.fn(async ({ where }: any) => where.id.in.map((id: string) => ({ id, name: id }))) } };
    const events = { forMonth: jest.fn(async () => ({ '2026-12-01': [[600, 'Lead Created', 'Acme', '']] })) };
    return { controller: new SalesCrmProductivityTimelineController(analytics as any, timeline as any, prisma as any, events as any), analytics, timeline, prisma, events };
  };

  it('lists the caller and the CRM members in their scope', async () => {
    const { controller, prisma } = make(['tm-1', 'tm-2']);
    const people = await controller.people({ id: 'lead-1' });
    expect(people.map((p: any) => p.id).sort()).toEqual(['lead-1', 'tm-1', 'tm-2']);
    expect(prisma.user.findMany.mock.calls[0][0].where).toMatchObject({ isActive: true, isSystemAccount: false });
  });

  it('an OWN-scope employee sees only themself', async () => {
    const { controller } = make([]);
    expect((await controller.people({ id: 'emp-1' })).map((p: any) => p.id)).toEqual(['emp-1']);
  });

  it('returns the timeline for a person in scope', async () => {
    const { controller, timeline } = make(['tm-1']);
    await expect(controller.data({ id: 'lead-1' }, 'tm-1', '2026-12')).resolves.toEqual({ person: { id: 'tm-1' }, month: '2026-12', crm: { '2026-12-01': [[600, 'Lead Created', 'Acme', '']] } });
    expect(timeline.build).toHaveBeenCalledWith('tm-1', '2026-12');
  });

  it('refuses a person outside the Sales CRM scope', async () => {
    const { controller, timeline, events } = make(['tm-1']);
    await expect(controller.data({ id: 'lead-1' }, 'someone-else', '2026-12')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(controller.data({ id: 'lead-1' }, '', '2026-12')).rejects.toBeInstanceOf(ForbiddenException);
    expect(timeline.build).not.toHaveBeenCalled();
    expect(events.forMonth).not.toHaveBeenCalled();
  });
});
