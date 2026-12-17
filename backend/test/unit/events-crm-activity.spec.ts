import { EventsController } from '../../src/modules/platform/events/events.controller';
import { LEAD_EVENTS_ALSO_IN_CRM } from '../../src/modules/platform/events/crm-activity.source';
import { actionSeverity, catalogueMatches } from '../../src/modules/business/sales-crm/audit/audit-catalogue';

/** Owner, 17 Dec 2026: every Sales CRM log entry is in the Apex activity log, once, in time order, within the CRM scope. */
const at = (minute: number) => new Date(Date.UTC(2026, 11, 17, 10, minute));
const apexRows = [{ id: 'e1', minute: 50 }, { id: 'e2', minute: 30 }, { id: 'e3', minute: 10 }].map(({ id, minute }) => ({ id, action: 'TICKET_CREATED', entityType: 'X', entityId: 'x', actorId: 'u1', actor: { id: 'u1', name: 'A' }, timestamp: at(minute) }));
const crmRows = [40, 20].map((minute, i) => ({ recordId: `apex.c${i + 1}`, source: 'apex', action: 'crm.lead.created', actionLabel: 'Lead created', entityType: 'lead', entityId: 'l1', status: null, occurredAt: at(minute).toISOString(), actor: { kind: 'apex', id: 'u2', name: 'CRM name' } }));

function build(scopeActorIds: string[] | null | 'none' = null) {
  const wheres: any[] = [];
  const prisma: any = {
    operationalEvent: {
      findMany: jest.fn(async ({ where, take, select }: any) => {
        wheres.push(where);
        return (select ? apexRows : apexRows.filter((row) => !where.id || where.id.in.includes(row.id))).slice(0, take);
      }),
      count: jest.fn(async () => apexRows.length),
      groupBy: jest.fn(async ({ by }: any) => (by[0] === 'action' ? [{ action: 'TICKET_CREATED', _count: { _all: 3 } }] : [{ actorId: 'u1' }])),
    },
    user: { findMany: jest.fn(async () => [{ id: 'u2', name: 'Apex name', avatar: null }]) },
  };
  const feed = {
    scopeActorIds: scopeActorIds === 'none' ? null : scopeActorIds,
    counts: async () => ({ total: crmRows.length, bySeverity: { info: 2 } }), actorIds: async () => ['u2'],
    newest: async (take: number) => crmRows.slice(0, take),
    open: async (rows: any[]) => rows.map((row) => ({ ...row, severity: 'info', before: null, after: { a: 1 }, metadata: null, ipAddress: null, userAgent: null })),
  };
  const source = { open: jest.fn(async () => (scopeActorIds === 'none' ? null : feed)), filterOptions: jest.fn() };
  const controller = new EventsController({} as any, { roleName: () => 'ADMIN' } as any, prisma, { now: () => at(59) } as any, source as any);
  return { controller, source, wheres };
}
const admin = { id: 'a1', role: { name: 'ADMIN' } };

describe('Sales CRM entries in the Apex activity log', () => {
  it('merges both logs newest first, page by page, with exact totals and nothing repeated or lost', async () => {
    const { controller } = build();
    const pages = [await controller.getEvents({ page: '1', limit: '2' }, admin), await controller.getEvents({ page: '2', limit: '2' }, admin), await controller.getEvents({ page: '3', limit: '2' }, admin)] as any[];
    expect(pages.flatMap((page) => page.items.map((item: any) => item.id))).toEqual(['e1', 'crm.apex.c1', 'e2', 'crm.apex.c2', 'e3']);
    expect(pages[0]).toMatchObject({ total: 5, totalPages: 3, summary: { byCategory: { tickets: 3, sales: 2 }, bySeverity: { info: 5 }, uniqueActors: 2 } });
    expect(pages[0].items[1]).toMatchObject({ category: 'sales', description: 'Lead created', recordType: 'Lead', actor: { name: 'Apex name' }, afterValue: { a: 1 }, entityUrl: '/sales-crm/leads?leadId=l1' });
  });

  it("leaves out Apex's own copy of a lead event only for people whose CRM entries are shown", async () => {
    const all = build(null);
    await all.controller.getEvents({ page: '1' }, admin);
    expect(all.wheres[0].AND).toContainEqual({ NOT: { action: { in: LEAD_EVENTS_ALSO_IN_CRM } } });
    const team = build(['u2']);
    await team.controller.getEvents({ page: '1' }, admin);
    expect(team.wheres[0].AND).toContainEqual({ NOT: { action: { in: LEAD_EVENTS_ALSO_IN_CRM }, actorId: { in: ['u2'] } } });
  });

  it('without CRM log access the Apex log is exactly as before', async () => {
    const { controller, wheres } = build('none');
    const page: any = await controller.getEvents({ page: '1' }, admin);
    expect(page.total).toBe(3);
    expect(JSON.stringify(wheres)).not.toContain('LEAD_CREATED');
  });

  it('asks the CRM log only where its entries belong, with the same filters', async () => {
    const { controller, source } = build();
    await controller.getEvents({ page: '1', category: 'tickets' }, admin);
    await controller.getEvents({ limit: '15' }, admin); // the dashboard's plain feed
    expect(source.open).not.toHaveBeenCalled();
    await controller.getEvents({ page: '1', category: 'sales', userId: 'u2', severity: 'warning', q: ' lead ', from: '2026-12-01T00:00:00.000Z' }, admin);
    expect(source.open).toHaveBeenCalledWith(admin, { actorIds: ['u2'], ranges: [{ gte: new Date('2026-12-01T00:00:00.000Z') }], action: undefined, entityType: undefined, severity: 'warning', search: 'lead' });
  });

  it('a CRM record type shows only CRM entries of that type', async () => {
    const { controller, source, wheres } = build();
    await controller.getEvents({ page: '1', crmRecordType: 'deal' }, admin);
    expect(source.open).toHaveBeenCalledWith(admin, expect.objectContaining({ entityType: 'deal' }));
    expect(wheres[0].id).toEqual({ in: [] });
  });

  it('gives CRM actions a severity and finds them by the words on screen', () => {
    expect(['crm.lead.created', 'crm.lead.archived', 'lead.delete', 'crm.lead.activity_deleted'].map(actionSeverity)).toEqual(['info', 'warning', 'critical', 'critical']);
    expect(catalogueMatches('LEAD_CREATED').actions).toContain('crm.lead.created');
    expect(catalogueMatches('owner changed').actions).toContain('crm.lead.owner_changed');
  });
});
