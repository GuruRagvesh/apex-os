/**
 * WP-18 slice 3: the scoped audit reader against real PostgreSQL.
 *
 * The merge, the keyset cursor, the scope predicates and the capped count are SQL, so they are proven here rather than
 * against a double. Every expected list below is worked out by hand from the rows seeded in beforeAll.
 */
import { PrismaService } from '../../src/prisma/prisma.service';
import { SalesAccessService } from '../../src/common/services/sales-access.service';
import { AuditReaderService } from '../../src/modules/business/sales-crm/audit/audit-reader.service';
import { SalesCrmAuthorizationService } from '../../src/modules/business/sales-crm/access/sales-crm-authorization.service';
import { HIDDEN, REDACTED } from '../../src/modules/business/sales-crm/audit/audit-redaction';
import { assertIsolatedDatabase, assertServerIdentity } from './db-guard';

const SALES = 'd-s18b-sales';
const OPS = 'd-s18b-ops';
const ADMIN = 'u-s18b-admin';
const MGR = 'u-s18b-mgr';
const TL = 'u-s18b-tl';
const E1 = 'u-s18b-e1';
const E2 = 'u-s18b-e2';
const E3 = 'u-s18b-e3';
const TEAM = 't-s18b-team';
const ALL_FIELDS = ['leads.contact.view', 'deals.amount.view', 'requirements.budget.view', 'sourcing.trainer_budget.view'];

function caller(id: string, scope: { level: string; departmentIds?: string[]; teamIds?: string[] }, extra: string[] = []) {
  return { id, salesCrmEntitlement: { userId: id, hasWorkspaceAccess: true, actions: ['crm.workspace.open', 'crm.audit.view', ...extra], scope: { departmentIds: [], teamIds: [], ...scope } } };
}
const company = caller(ADMIN, { level: 'COMPANY' }, ALL_FIELDS);
const manager = caller(MGR, { level: 'DEPARTMENT', departmentIds: [SALES] });
const lead = caller(TL, { level: 'TEAM', teamIds: [TEAM] });
const own = caller(E2, { level: 'OWN' });

async function status(p: Promise<unknown>): Promise<{ status: number; code?: string }> {
  try {
    await p;
    return { status: 200 };
  } catch (error: any) {
    return { status: error.getStatus(), code: error.getResponse()?.code };
  }
}

describe('S18b Sales CRM audit reader: merge, scope, redaction and paging (PostgreSQL)', () => {
  let prisma: PrismaService;
  let reader: AuditReaderService;

  // id -> [store, actor, time]; times are UTC.
  const apexRows: Array<[string, string, string, string, string, any?]> = [
    // id, userId, action, entityType, createdAt, details
    ['a01', ADMIN, 'crm.settings.configuration_updated', 'sales_crm.settings', '2026-11-10T10:00:00.000Z', { metadata: { reason: 'x', apiKey: 'k-1' } }],
    ['a02', MGR, 'crm.lead.created', 'sales_crm.lead', '2026-11-10T09:00:00.000Z', { metadata: { email: 'c@x.test', amount: 500 } }],
    ['a03', E1, 'crm.lead.stage_changed', 'sales_crm.lead', '2026-11-10T08:00:00.000Z'],
    ['a04', E1, 'crm.followup.created', 'sales_crm.followup', '2026-11-10T08:00:00.000Z'],
    ['a05', E2, 'crm.deal.created', 'sales_crm.deal', '2026-11-10T07:00:00.000Z', { after: { deal: { dealValue: 900, contact: { phone: '9' } } } }],
    ['a06', E3, 'crm.client.created', 'sales_crm.client', '2026-11-10T06:00:00.000Z'],
    ['a07', TL, 'crm.template.created', 'sales_crm.communication_template', '2026-11-10T05:00:00.000Z'],
    // Never visible: not CRM rows.
    ['x01', ADMIN, 'TICKET_CREATED', 'Ticket', '2026-11-10T11:00:00.000Z'],
    ['x02', MGR, 'SALES_CRM_DEPARTMENT_DEFAULT_CHANGED', 'Department', '2026-11-10T11:00:00.000Z'],
    ['x03', E1, 'crm.lead.created', 'Lead', '2026-11-10T11:00:00.000Z'],
  ];
  const legacyRows: Array<[string, string | null, string | null, string, string, string, any?]> = [
    // id, userId, legacyUserId, action, collection, createdAt, extra
    ['l01', E1, 'old-e1', 'lead.create', 'leads', '2026-11-10T08:00:00.000Z', { afterJson: { email: 'old@x.test' }, ipAddress: '10.0.0.1', userAgent: 'UA' }],
    ['l02', null, 'old-gone', 'lead.update', 'leads', '2026-11-09T12:00:00.000Z'],
    ['l03', null, null, 'MASTER_DATA_IMPORT', 'client_master', '2026-11-09T11:00:00.000Z'],
    ['l04', E2, 'old-e2', 'auth.login', 'sessions', '2026-11-09T10:00:00.000Z'],
    ['l05', MGR, 'old-mgr', 'deal.update', 'deals', '2026-11-09T09:00:00.000Z', { beforeJson: { amount: 100, password: 'p' } }],
  ];

  /** The full COMPANY order: time desc, apex before legacy at the same instant, id desc. */
  const COMPANY_ORDER = ['apex.a01', 'apex.a02', 'apex.a04', 'apex.a03', 'legacy.l01', 'apex.a05', 'apex.a06', 'apex.a07', 'legacy.l02', 'legacy.l03', 'legacy.l04', 'legacy.l05'];

  beforeAll(async () => {
    assertIsolatedDatabase();
    prisma = new PrismaService();
    await prisma.$connect();
    await assertServerIdentity(prisma as any);
    await prisma.$executeRawUnsafe(`TRUNCATE TABLE activity_logs, sales_crm_legacy_audit_logs, sales_crm_legacy_user_maps, sales_crm_migration_batches, team_members, teams, users, roles, departments RESTART IDENTITY CASCADE`);
    await prisma.department.createMany({ data: [{ id: SALES, name: 'S18b Sales' }, { id: OPS, name: 'S18b Ops' }] as any });
    const role = await prisma.role.create({ data: { id: 'r-s18b', name: 'EMPLOYEE', level: 4 } as any });
    const dept: Record<string, string | null> = { [ADMIN]: null, [MGR]: SALES, [TL]: SALES, [E1]: SALES, [E2]: SALES, [E3]: OPS };
    for (const id of Object.keys(dept)) {
      await prisma.user.create({ data: { id, roleId: role.id, name: `Name ${id.slice(7)}`, departmentId: dept[id], email: `${id}@integration.invalid`, password: 'x', currentStatus: 'OFFLINE' } as any });
    }
    await prisma.salesCrmMember.createMany({
      data: Object.keys(dept).map((userId) => ({ userId, state: 'ACTIVE', departmentId: dept[userId] })),
    });
    for (const userId of Object.keys(dept)) {
      await prisma.salesCrmAccessProfile.create({
        data: { userId, mode: 'GRANT', createdById: ADMIN, updatedById: ADMIN, functions: { create: [{ function: 'PRE_SALES' }] } } as any,
      });
    }
    const authorization = new SalesCrmAuthorizationService(
      prisma,
      { now: () => new Date('2026-11-10T12:00:00.000Z'), companyTimezone: () => 'Asia/Kolkata' } as any,
      {} as any,
      {} as any,
    );
    reader = new AuditReaderService(
      prisma,
      new SalesAccessService(prisma, { roleName: () => 'EMPLOYEE', isAdmin: () => false } as any),
      authorization,
    );
    await prisma.team.create({ data: { id: TEAM, name: 'S18b Team', departmentId: SALES, teamLeadId: TL, members: { create: [{ userId: E1 }] } } as any });

    for (const [id, userId, action, entityType, at, details] of apexRows) {
      await prisma.$executeRawUnsafe(`INSERT INTO activity_logs (id, "userId", action, "entityType", "entityId", details, "createdAt") VALUES ($1, $2, $3, $4, $5, $6::jsonb, ($7::timestamptz AT TIME ZONE 'UTC'))`, id, userId, action, entityType, `ent-${id}`, JSON.stringify(details ?? null), at);
    }
    const batch = await prisma.salesCrmMigrationBatch.create({ data: { mode: 'DRY_RUN', sourceSnapshotLabel: 's18b', sourceManifest: {}, operatorId: ADMIN } as any });
    await prisma.salesCrmLegacyUserMap.createMany({
      data: [
        { legacyUserId: 'old-e1', legacyFullName: 'Old E1', legacyEmail: 'old-e1@source.invalid', apexUserId: E1, matchMethod: 'EMAIL' },
        { legacyUserId: 'old-gone', legacyFullName: 'Former Rep', legacyEmail: 'former@source.invalid', apexUserId: null, matchMethod: 'UNMATCHED' },
      ] as any,
    });
    for (const [id, userId, legacyUserId, action, collection, at, extra] of legacyRows) {
      await prisma.salesCrmLegacyAuditLog.create({ data: { id, legacyId: `leg-${id}`, userId, legacyUserId, action, collection, entityId: `ent-${id}`, status: 'SUCCESS', createdAt: new Date(at), migrationBatchId: batch.id, ...(extra ?? {}) } as any });
    }
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  const ids = (page: { items: Array<{ recordId: string }> }) => page.items.map((item) => item.recordId);

  it('COMPANY: merges both stores in a deterministic order and leaves out every non-CRM row', async () => {
    const page = await reader.list({ limit: 50 } as any, company);
    expect(ids(page)).toEqual(COMPANY_ORDER);
    expect(page).toEqual(expect.objectContaining({ total: 12, totalCapped: false, nextCursor: null }));
  });

  it('keyset paging walks every row exactly once, and stays stable when newer rows arrive between pages', async () => {
    const seen: string[] = [];
    let cursor: string | undefined;
    let first = true;
    do {
      const page: any = await reader.list({ limit: 3, cursor } as any, company);
      seen.push(...ids(page));
      cursor = page.nextCursor ?? undefined;
      if (first) {
        first = false;
        // A newer CRM row lands after the first page; it must not shift or repeat what follows.
        await prisma.$executeRawUnsafe(`INSERT INTO activity_logs (id, "userId", action, "entityType", "createdAt") VALUES ('a99', $1, 'crm.lead.updated', 'sales_crm.lead', now() AT TIME ZONE 'UTC')`, ADMIN);
      }
    } while (cursor);
    expect(seen).toEqual(COMPANY_ORDER);
    await prisma.$executeRawUnsafe(`DELETE FROM activity_logs WHERE id = 'a99'`);
  });

  it('DEPARTMENT: only actors in the scope departments; no legacy rows without an Apex actor; no identity events', async () => {
    const page = await reader.list({ limit: 50 } as any, manager);
    expect(ids(page)).toEqual(['apex.a02', 'apex.a04', 'apex.a03', 'legacy.l01', 'apex.a05', 'apex.a07', 'legacy.l05']);
    expect(page.total).toBe(7);
  });

  it('TEAM: the team lead and team members only', async () => {
    expect(ids(await reader.list({ limit: 50 } as any, lead))).toEqual(['apex.a04', 'apex.a03', 'legacy.l01', 'apex.a07']);
  });

  it('OWN: the caller only, and their own former-CRM identity event stays COMPANY-only', async () => {
    const page = await reader.list({ limit: 50 } as any, own);
    expect(ids(page)).toEqual(['apex.a05']);
    expect(page.total).toBe(1);
  });

  it('a scope override applies: an employee given DEPARTMENT scope sees the department', async () => {
    expect(ids(await reader.list({ limit: 50 } as any, caller(E2, { level: 'DEPARTMENT', departmentIds: [SALES] })))).toEqual(['apex.a02', 'apex.a04', 'apex.a03', 'legacy.l01', 'apex.a05', 'apex.a07', 'legacy.l05']);
  });

  it('an actorId outside scope returns an empty page (not a 403); inside scope it filters both stores', async () => {
    expect(await reader.list({ limit: 50, actorId: E3 } as any, manager)).toEqual({ items: [], nextCursor: null, total: 0, totalCapped: false });
    expect(ids(await reader.list({ limit: 50, actorId: E1 } as any, manager))).toEqual(['apex.a04', 'apex.a03', 'legacy.l01']);
  });

  it('filters by source, action, entity type, entity id and date range', async () => {
    expect(ids(await reader.list({ limit: 50, source: 'legacy' } as any, company))).toEqual(['legacy.l01', 'legacy.l02', 'legacy.l03', 'legacy.l04', 'legacy.l05']);
    expect(ids(await reader.list({ limit: 50, action: 'crm.lead.created' } as any, company))).toEqual(['apex.a02']);
    expect(ids(await reader.list({ limit: 50, entityType: 'lead' } as any, company))).toEqual(['apex.a02', 'apex.a03', 'legacy.l01', 'legacy.l02']);
    expect(ids(await reader.list({ limit: 50, entityType: 'identity' } as any, company))).toEqual(['legacy.l04']);
    expect(ids(await reader.list({ limit: 50, entityType: 'identity' } as any, own))).toEqual([]);
    expect(ids(await reader.list({ limit: 50, entityId: 'ent-l03' } as any, company))).toEqual(['legacy.l03']);
    expect(ids(await reader.list({ limit: 50, from: '2026-11-10T07:30:00.000Z', to: '2026-11-10T09:30:00.000Z' } as any, company))).toEqual(['apex.a02', 'apex.a04', 'apex.a03', 'legacy.l01']);
    expect(await status(reader.list({ limit: 50, from: '2025-01-01T00:00:00.000Z', to: '2026-11-10T00:00:00.000Z' } as any, company))).toEqual({ status: 400, code: 'SALES_CRM_AUDIT_QUERY_INVALID' });
  });

  it('labels actors: Apex users by name, unmapped former users by name only, system rows as System', async () => {
    const page = await reader.list({ limit: 50, source: 'legacy' } as any, company);
    const actors = Object.fromEntries(page.items.map((item) => [item.recordId, item.actor]));
    expect(actors['legacy.l01']).toEqual({ kind: 'apex', id: E1, name: 'Name e1' });
    expect(actors['legacy.l02']).toEqual({ kind: 'legacy', name: 'Former Rep' });
    expect(actors['legacy.l03']).toEqual({ kind: 'system', name: 'System' });
    expect(JSON.stringify(page)).not.toMatch(/source\.invalid/);
  });

  it('detail: same scope as the list, 404 for out-of-scope, missing and non-CRM ids', async () => {
    expect((await reader.detail('apex.a02', manager)).recordId).toBe('apex.a02');
    for (const [id, user] of [['apex.a06', manager], ['apex.a01', own], ['legacy.l02', manager], ['legacy.l04', own], ['apex.x01', company], ['apex.x02', company], ['apex.x03', company], ['apex.nope', company]] as const) {
      expect(await status(reader.detail(id, user))).toEqual({ status: 404, code: 'SALES_CRM_AUDIT_NOT_FOUND' });
    }
  });

  it('detail redacts nested contact and money fields without the actions, and secrets always', async () => {
    const forManager = await reader.detail('apex.a02', manager);
    expect(forManager.metadata).toEqual({ email: HIDDEN, amount: HIDDEN });
    const forAdmin = await reader.detail('apex.a02', company);
    expect(forAdmin.metadata).toEqual({ email: 'c@x.test', amount: 500 });
    expect((await reader.detail('apex.a01', company)).metadata).toEqual({ reason: 'x', apiKey: REDACTED });
    expect((await reader.detail('apex.a05', manager)).after).toEqual({ deal: { dealValue: HIDDEN, contact: { phone: HIDDEN } } });
    expect((await reader.detail('legacy.l05', manager)).before).toEqual({ amount: HIDDEN, password: REDACTED });
  });

  it('IP address and user agent only for COMPANY scope', async () => {
    expect(await reader.detail('legacy.l01', company)).toEqual(expect.objectContaining({ ipAddress: '10.0.0.1', userAgent: 'UA', after: { email: 'old@x.test' } }));
    expect(await reader.detail('legacy.l01', manager)).toEqual(expect.objectContaining({ ipAddress: null, userAgent: null, after: { email: HIDDEN } }));
  });

  it('filter options: actors in scope only (former users only for COMPANY, by name), static catalogue', async () => {
    const forManager = await reader.filterOptions(manager);
    expect(forManager.actors.map((a: any) => a.id).sort()).toEqual([E1, E2, MGR, TL].sort());
    const forCompany = await reader.filterOptions(company);
    expect(forCompany.actors).toEqual(expect.arrayContaining([{ kind: 'legacy', label: 'Former Rep' }]));
    expect(JSON.stringify(forCompany)).not.toMatch(/source\.invalid/);
    expect(forCompany.actions).toEqual(forManager.actions);
  });

  it('caps the total at 10,000 and says so', async () => {
    await prisma.$executeRawUnsafe(`INSERT INTO activity_logs (id, "userId", action, "entityType", "createdAt") SELECT 'bulk' || g, $1, 'crm.lead.updated', 'sales_crm.lead', TIMESTAMP '2026-01-01' + g * INTERVAL '1 second' FROM generate_series(1, 10050) g`, E3);
    const page = await reader.list({ limit: 10 } as any, company);
    expect(page).toEqual(expect.objectContaining({ total: 10000, totalCapped: true }));
    expect(page.items).toHaveLength(10);
    const scoped = await reader.list({ limit: 10 } as any, manager);
    expect(scoped).toEqual(expect.objectContaining({ total: 7, totalCapped: false }));
  });
});
