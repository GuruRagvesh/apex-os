/**
 * WP-20 slice S2: scope-checked recipients and fixed notification copy.
 *   B-U5  a replayed event never creates a second row per recipient
 *   B-U7  oversight is chosen by the evaluated crm.access.admin action, never by role name
 *   B-U8  out-of-scope, inactive and no-access users are dropped
 *   B-U9  one entry per user across groups, capped
 *   B-U10 lead.communication_logged never notifies (actor echo only)
 *   B-U13 historical and import paths create nothing
 *   copy  sentinel business data never reaches title, message or link
 *   target every link points at a route that exists in the frontend
 */
import * as fs from 'fs';
import * as path from 'path';
import { SalesCrmEventsService } from '../../src/modules/business/sales-crm/common/sales-crm-events.service';
import { SALES_CRM_LIFECYCLE_EVENTS, SalesCrmLifecycleEventCode } from '../../src/modules/business/sales-crm/common/sales-crm-lifecycle-events';
import { SALES_CRM_NOTIFICATION_COPY, copyFor, targetFor } from '../../src/modules/business/sales-crm/common/sales-crm-notification-copy';
import { SalesCrmNotificationService } from '../../src/modules/business/sales-crm/common/sales-crm-notification.service';
import { CRM_ROLE_ADMIN_MEMBER_WHERE } from '../../src/modules/business/sales-crm/access/sales-crm-access.constants';
import { SALES_CRM_MAX_RECIPIENTS, SalesCrmRecipientResolverService } from '../../src/modules/business/sales-crm/common/sales-crm-recipient-resolver.service';

const COMMON = path.join(__dirname, '../../src/modules/business/sales-crm/common');
const CODES = Object.keys(SALES_CRM_LIFECYCLE_EVENTS) as SalesCrmLifecycleEventCode[];

interface World {
  /** user id → entitlement */
  users: Record<string, { access?: boolean; actions?: string[]; active?: boolean; profile?: boolean; system?: boolean }>;
  /** `${userId}:${recordId}` the user may see */
  scope: Set<string>;
  lead?: { ownerId: string };
  requirement?: { ownerId: string; createdById?: string; sourcingLeadId?: string; lead?: { ownerId: string } };
  followup?: { createdById: string; leadId: string; lead: { ownerId: string } };
}

function build(world: World) {
  const tx: any = {
    lead: { findUnique: jest.fn(async () => world.lead ?? null), count: jest.fn(async ({ where }: any) => (world.scope.has(`${where.AND[1].__for}:${where.AND[0].id}`) ? 1 : 0)) },
    requirement: { findUnique: jest.fn(async () => world.requirement ?? null), count: jest.fn(async ({ where }: any) => (world.scope.has(`${where.AND[1].__for}:${where.AND[0].id}`) ? 1 : 0)) },
    followUp: { findUnique: jest.fn(async () => world.followup ?? null) },
    user: {
      findMany: jest.fn(async ({ where }: any) => {
        expect(where.isActive).toBe(true);
        expect(where.isSystemAccount).toBe(false);
        const eligible = (u: any) => u.active !== false && !u.system;
        if (where.id) return where.id.in.filter((id: string) => world.users[id] && eligible(world.users[id])).map((id: string) => ({ id }));
        if (where.salesCrmMember) return Object.entries(world.users).filter(([, u]) => eligible(u)).map(([id]) => ({ id }));
        // A live access profile, or an ACTIVE member whose CRM access comes from the Apex role (narrowing only; the action decides).
        expect(where.OR).toEqual([{ salesCrmAccessProfile: { is: { endedAt: null } } }, CRM_ROLE_ADMIN_MEMBER_WHERE]);
        return Object.entries(world.users).filter(([, u]) => eligible(u) && u.profile !== false).map(([id]) => ({ id }));
      }),
    },
  };
  const authorization = {
    snapshot: jest.fn(async (id: string) => {
      const u = world.users[id];
      return { userId: id, hasWorkspaceAccess: Boolean(u && u.access !== false), actions: u?.actions ?? [], scope: { level: 'OWN' } };
    }),
  };
  const access = {
    buildLeadWhereForUser: jest.fn(async (_f: any, user: any) => ({ __for: user.id })),
    buildRequirementWhere: jest.fn(async (user: any) => ({ __for: user.id })),
  };
  const resolver = new SalesCrmRecipientResolverService(authorization as any, access as any);
  return { tx, resolver, authorization, access };
}

describe('WP-20 S2 recipient resolver', () => {
  it('B-U7 selects oversight by the evaluated crm.access.admin action, not by role', async () => {
    const world: World = {
      users: { owner: { actions: [] }, boss: { actions: ['crm.access.admin'] }, plainManager: { actions: ['leads.view'] }, admin: { actions: ['crm.access.admin'] } },
      scope: new Set(['owner:r1', 'boss:r1', 'plainManager:r1', 'admin:r1']),
      requirement: { ownerId: 'owner' },
    };
    const { tx, resolver } = build(world);
    const ids = await resolver.resolve(tx, { eventType: 'requirement.received', actorId: 'actor', requirementId: 'r1' });
    expect(ids.sort()).toEqual(['admin', 'boss', 'owner']);
    expect(ids).not.toContain('plainManager');
  });

  it('B-U7 no role-name filter exists anywhere in the sales-crm common folder', () => {
    for (const file of fs.readdirSync(COMMON).filter((f) => f.endsWith('.ts'))) {
      const source = fs.readFileSync(path.join(COMMON, file), 'utf8');
      expect(source).not.toMatch(/role:\s*\{\s*name/);
      expect(source).not.toMatch(/['"](SUPER_ADMIN|ADMIN)['"]/);
      expect(source).not.toMatch(/roleName/);
    }
  });

  it('B-U8 drops out-of-scope, inactive, no-access and profile-less users', async () => {
    const world: World = {
      users: {
        owner: { actions: [] }, outOfScope: { actions: ['crm.access.admin'] }, gone: { actions: ['crm.access.admin'], active: false },
        noAccess: { actions: ['crm.access.admin'], access: false }, noProfile: { actions: ['crm.access.admin'], profile: false }, inScope: { actions: ['crm.access.admin'] },
      },
      scope: new Set(['owner:l1', 'inScope:l1', 'gone:l1', 'noAccess:l1', 'noProfile:l1']),
      lead: { ownerId: 'owner' }, requirement: undefined,
    };
    world.requirement = undefined;
    const { tx, resolver } = build(world);
    const ids = await resolver.resolve(tx, { eventType: 'system.alert', actorId: 'x', leadId: 'l1' });
    // system.alert has notifyStakeholders false and carries a lead id here only to exercise the scope check
    expect(ids).toEqual(['inScope']);
    const lead = await resolver.resolve(tx, { eventType: 'lead.created', actorId: 'actor', leadId: 'l1', explicitTargetUserIds: ['outOfScope', 'gone', 'noAccess'] });
    // 18 Dec 2026 (owner): Sales CRM administrators get every lead notification; the out-of-scope, inactive and no-access ones still do not.
    expect(lead).toEqual(['owner', 'inScope']);
  });

  it('B-U8 follow-ups are checked through their lead and requirements through the requirement scope', async () => {
    const world: World = {
      users: { creator: {}, leadOwner: {}, stranger: {} },
      scope: new Set(['leadOwner:lead-9', 'creator:lead-9']),
      followup: { createdById: 'creator', leadId: 'lead-9', lead: { ownerId: 'leadOwner' } },
    };
    const { tx, resolver, access } = build(world);
    const ids = await resolver.resolve(tx, { eventType: 'followup.created', actorId: 'actor', leadId: 'lead-9', followupId: 'f1', explicitTargetUserIds: ['stranger'] });
    expect(ids.sort()).toEqual(['creator', 'leadOwner']);
    expect(tx.lead.count).toHaveBeenCalledWith({ where: { AND: [{ id: 'lead-9' }, expect.anything()] } });
    expect(access.buildLeadWhereForUser).toHaveBeenCalled();
  });

  it('B-U8 client and trainer records fail closed because no scope builder exists for them', async () => {
    const { tx, resolver } = build({ users: { u1: {} }, scope: new Set() });
    await expect(resolver.resolve(tx, { eventType: 'client.created', actorId: 'a', explicitTargetUserIds: ['u1'] })).resolves.toEqual([]);
  });

  it('B-U9 dedupes a user found in several groups and keeps the cap', async () => {
    const world: World = { users: { owner: { actions: ['crm.access.admin'] } }, scope: new Set(['owner:r1']), requirement: { ownerId: 'owner', createdById: 'owner', sourcingLeadId: 'owner', lead: { ownerId: 'owner' } } };
    const one = build(world);
    await expect(one.resolver.resolve(one.tx, { eventType: 'requirement.received', actorId: 'a', requirementId: 'r1', explicitTargetUserIds: ['owner'] })).resolves.toEqual(['owner']);
    expect(one.authorization.snapshot).toHaveBeenCalledTimes(1);

    const users: World['users'] = {}; const scope = new Set<string>();
    for (let i = 0; i < SALES_CRM_MAX_RECIPIENTS + 50; i++) { users[`u${String(i).padStart(4, '0')}`] = { actions: ['crm.access.admin'] }; scope.add(`u${String(i).padStart(4, '0')}:r1`); }
    const many = build({ users, scope, requirement: { ownerId: 'u0000' } });
    const ids = await many.resolver.resolve(many.tx, { eventType: 'requirement.received', actorId: 'a', requirementId: 'r1' });
    expect(ids).toHaveLength(SALES_CRM_MAX_RECIPIENTS);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids[0]).toBe('u0000');
  });

  it('a directly targeted system account is refused even if the evaluator would grant it access', async () => {
    const world: World = { users: { sys: { system: true, actions: ['crm.access.admin'] }, human: {} }, scope: new Set(['sys:l1', 'human:l1']), lead: { ownerId: 'sys' } };
    const { tx, resolver } = build(world);
    await expect(resolver.resolve(tx, { eventType: 'lead.created', actorId: 'actor', leadId: 'l1', explicitTargetUserIds: ['sys', 'human'] })).resolves.toEqual(['human']);
    await expect(resolver.resolve(tx, { eventType: 'requirement.received', actorId: 'actor', leadId: 'l1' })).resolves.not.toContain('sys');
  });

  it('every group (explicit, stakeholder, oversight) fails closed for inactive, system, no-access and out-of-scope users', async () => {
    const bad = { inactive: { active: false }, system: { system: true }, noAccess: { access: false }, outOfScope: {} } as World['users'];
    const users: World['users'] = { ...bad };
    for (const k of Object.keys(bad)) users[k] = { ...bad[k], actions: ['crm.access.admin'] };
    const world: World = { users, scope: new Set(['inactive:r1', 'system:r1', 'noAccess:r1']), requirement: { ownerId: 'inactive', createdById: 'system', sourcingLeadId: 'noAccess', lead: { ownerId: 'outOfScope' } } };
    const { tx, resolver } = build(world);
    await expect(resolver.resolve(tx, { eventType: 'requirement.received', actorId: 'actor', requirementId: 'r1', explicitTargetUserIds: Object.keys(bad) })).resolves.toEqual([]);
  });

  it('D7 ownership codes notify the explicit targets and administrators, never the lead owner', async () => {
    const world: World = {
      users: { newOwner: {}, oldOwner: {}, boss: { actions: ['crm.access.admin'] }, requester: {} },
      scope: new Set(['newOwner:l1', 'oldOwner:l1', 'boss:l1', 'requester:l1']), lead: { ownerId: 'oldOwner' },
    };
    const { tx, resolver } = build(world);
    const ids = await resolver.resolve(tx, { eventType: 'lead.owner_changed', actorId: 'actor', leadId: 'l1', explicitTargetUserIds: ['newOwner', 'requester'] });
    // 18 Dec 2026 (owner): administrators (crm.access.admin) are told about every lead notification, reassignments included.
    expect(ids.sort()).toEqual(['boss', 'newOwner', 'requester']);
  });
});

function chain(recipients: string[]) {
  const rows: any[] = [];
  const tx: any = {
    salesCrmNotification: { upsert: jest.fn(async ({ create }: any) => ({ id: 'crm', ...create })), findFirst: jest.fn(async () => null) },
    notification: {
      upsert: jest.fn(async ({ where, create }: any) => {
        const key = `${where.userId_dedupeKey.userId}:${where.userId_dedupeKey.dedupeKey}`;
        const existing = rows.find((r) => r.key === key);
        if (existing) return existing.row;
        const row = { id: `apex-${rows.length}`, ...create };
        rows.push({ key, row });
        return row;
      }),
    },
  };
  const audit = { record: jest.fn(async () => undefined) };
  const resolver = { dashboardObservers: jest.fn(async () => []), resolve: jest.fn(async () => recipients) };
  const realtime = { deliver: jest.fn() };
  const notifications = new SalesCrmNotificationService(realtime as any);
  return { events: new SalesCrmEventsService(audit as any, resolver as any, notifications), tx, rows, audit, resolver, realtime, notifications };
}

describe('WP-20 S2 events, copy and idempotency', () => {
  it('B-U5 the same sourceEventId for the same recipient is one Apex row and one CRM row', async () => {
    const h = chain([]);
    const input: any = { sourceEventId: 'evt-1', targetUserId: 'u1', eventType: 'lead.created', entityType: 'lead', entityId: 'l1', title: 't', message: 'm' };
    const first = await h.notifications.persistNew(h.tx, input);
    const second = await h.notifications.persistNew(h.tx, input);
    expect(h.rows).toHaveLength(1);
    expect(second.notificationId).toBe(first.notificationId);
    expect(h.tx.salesCrmNotification.upsert.mock.calls[0][0].where).toEqual({ sourceEventId_targetUserId: { sourceEventId: 'evt-1', targetUserId: 'u1' } });
  });

  it('B-U5 one Apex row per recipient and one envelope per recipient plus the actor echo', async () => {
    const h = chain(['u1', 'u2']);
    const out = await h.events.record(h.tx, { eventType: 'lead.created', aggregateId: 'l1', actorId: 'actor', leadId: 'l1' });
    expect(h.rows).toHaveLength(2);
    expect(out.map((e) => e.userId)).toEqual(['u1', 'u2', 'actor']);
    expect(out[2].notificationId).toBeNull();
  });

  it('B-U10 lead.communication_logged creates no notification, only the actor echo', async () => {
    const h = chain(['u1']);
    const out = await h.events.record(h.tx, { eventType: 'lead.communication_logged', aggregateId: 'l1', actorId: 'actor', leadId: 'l1' });
    expect(h.resolver.resolve).not.toHaveBeenCalled();
    expect(h.rows).toHaveLength(0);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ userId: 'actor', notificationId: null, popup: false });
    expect(h.audit.record).toHaveBeenCalledTimes(1);
  });

  it('B-U13 persistHistorical writes no Apex row and never delivers', async () => {
    const h = chain([]);
    const tx: any = { salesCrmNotification: { create: jest.fn(async () => ({ id: 'h' })) }, notification: { create: jest.fn(), upsert: jest.fn() } };
    await h.notifications.persistHistorical(tx, { targetUserId: 'u1', eventType: 'lead.created', entityType: 'lead', entityId: 'l1', title: 'x', message: 'y', legacyId: 'L', migrationBatchId: 'B' } as any);
    expect(tx.salesCrmNotification.create).toHaveBeenCalledTimes(1);
    expect(tx.notification.create).not.toHaveBeenCalled();
    expect(tx.notification.upsert).not.toHaveBeenCalled();
    expect(h.realtime.deliver).not.toHaveBeenCalled();
  });

  it('B-U13 the import path passes suppressEvents, so leads and requirement import services never call record()', () => {
    const leads = fs.readFileSync(path.join(COMMON, '../leads.service.ts'), 'utf8');
    expect(leads).toMatch(/options\.suppressEvents \? \[\] : await this\.events\.record/);
  });

  it('copy: producers pass ids only; sentinel business data never appears in title, message or link', async () => {
    const SENTINELS = ['Sentinel Company Qxv', 'Sentinel Person Zoltan', 'sentinel.zoltan@sentinel.test', '+91 98765 43210', '9876543.21', 'SENTINEL-BUDGET-4410', 'SENTINEL-RATE-5520', 'sentinel-secret-proposal.pdf', 'Sentinel Trainer Title'];
    for (const code of CODES) {
      const h = chain(['u1']);
      const meta = { company: SENTINELS[0], name: SENTINELS[1], email: SENTINELS[2], amount: SENTINELS[4], file: SENTINELS[7] };
      // The only inputs a producer can give are ids and audit metadata; metadata must not leak into the visible copy.
      await h.events.record(h.tx, { eventType: code, aggregateId: 'rec1', actorId: 'actor', leadId: 'lead1', requirementId: 'req1', metadata: meta as any });
      for (const { row } of h.rows) {
        const visible = `${row.title}|${row.message}|${row.link}`;
        for (const s of SENTINELS) expect(visible).not.toContain(s);
        expect(row.title).toBe(copyFor(code).title);
        expect(row.message).toBe(copyFor(code).message);
        expect(row.message).not.toMatch(/\$\{|undefined|null/);
      }
      for (const call of h.tx.salesCrmNotification.upsert.mock.calls) {
        const create = call[0].create;
        for (const s of SENTINELS) expect(`${create.title}|${create.message}|${create.actionUrl}`).not.toContain(s);
      }
    }
  });

  it('copy: the realtime envelope still carries no entity or record id', async () => {
    const h = chain(['u1']);
    const out = await h.events.record(h.tx, { eventType: 'requirement.received', aggregateId: 'req-secret-id', actorId: 'actor', requirementId: 'req-secret-id', leadId: 'lead-secret-id' });
    for (const envelope of out) {
      const json = JSON.stringify(envelope);
      expect(json).not.toContain('req-secret-id');
      expect(json).not.toContain('lead-secret-id');
      expect(Object.keys(envelope).sort()).toEqual(['eventId', 'notificationId', 'popup', 'topics', 'userId']);
    }
  });

  it('copy: every notifying code has fixed copy and the catalogue holds no placeholders', () => {
    for (const code of CODES) {
      const cfg = SALES_CRM_LIFECYCLE_EVENTS[code];
      if (cfg.notifyAdmins || cfg.notifyStakeholders || cfg.explicitOnly) expect(SALES_CRM_NOTIFICATION_COPY[code]).toBeDefined();
    }
    for (const copy of Object.values(SALES_CRM_NOTIFICATION_COPY)) {
      expect(`${copy!.title} ${copy!.message}`).not.toMatch(/\$\{|\{\w+\}|%s/);
    }
    expect(copyFor('not.a.code')).toEqual({ title: 'Sales CRM update', message: 'There is an update in Sales CRM.' });
  });
});

describe('WP-20 S2 navigation targets', () => {
  const APP = path.join(__dirname, '../../../frontend/app/(workspaces)/sales-crm');
  const pageRoutes = (dir: string, prefix = '/sales-crm'): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.isDirectory()) return pageRoutes(path.join(dir, entry.name), `${prefix}/${entry.name}`);
    return entry.name === 'page.tsx' ? [prefix] : [];
  });
  const routes = pageRoutes(APP);
  const matchesRoute = (pathname: string) => routes.some((route) => new RegExp(`^${route.replace(/\[[^\]]+\]/g, '[A-Za-z0-9_-]+')}$`).test(pathname));

  it('every link targetFor can produce matches an existing frontend page', () => {
    const ids = { leadId: 'clead123', requirementId: 'creq123', clientId: 'cclient123', trainerId: 'ctrainer123' };
    expect(routes).toEqual(expect.arrayContaining(['/sales-crm/leads', '/sales-crm/requirements-sourcing/[id]', '/sales-crm/clients/[id]', '/sales-crm/trainers/[id]', '/sales-crm/dashboard']));
    for (const code of [...CODES, 'unknown.code']) {
      for (const withIds of [ids, {}]) {
        const target = targetFor(code, withIds);
        expect(target.startsWith('/sales-crm')).toBe(true);
        expect(target).not.toMatch(/^\/\/|:\/\//);
        const url = new URL(target, 'http://local');
        expect(matchesRoute(url.pathname)).toBe(true);
        for (const key of url.searchParams.keys()) expect(['leadId', 'tab']).toContain(key);
      }
    }
    expect(targetFor('lead.created', ids)).toBe('/sales-crm/leads?leadId=clead123');
    expect(targetFor('followup.created', ids)).toBe('/sales-crm/leads?leadId=clead123&tab=followup');
    expect(targetFor('requirement.received', ids)).toBe('/sales-crm/requirements-sourcing/creq123');
  });

  it('an id with unsafe characters never reaches a link', () => {
    expect(targetFor('lead.created', { leadId: 'x?next=https://evil.test' })).toBe('/sales-crm/leads');
    expect(targetFor('requirement.received', { requirementId: '../../admin' })).toBe('/sales-crm/requirements-sourcing');
  });

  it('the tab value the link uses is one the Leads screen reads', () => {
    const tabs = fs.readFileSync(path.join(__dirname, '../../../platforms/business/sales-crm/leads/frontend/components/LeadTabs.tsx'), 'utf8');
    expect(tabs).toContain('queryTab === "followup"');
    const screen = fs.readFileSync(path.join(__dirname, '../../../platforms/business/sales-crm/leads/frontend/screens/SalesCrmLeads.tsx'), 'utf8');
    expect(screen).toContain('searchParams.get("leadId")');
  });
});


describe('Live dashboard observers are separate from notification recipients', () => {
  it('refreshes only workspace-enabled dashboard viewers with scoped leads, including profile-less administrators', async () => {
    const { resolver, tx, access, authorization } = build({ users: {
      manager: { actions: ['dashboard.analytics.view'] },
      admin: { actions: ['dashboard.analytics.view'], profile: false },
      out: { actions: ['dashboard.analytics.view'] },
      employee: { actions: ['leads.view'] },
      denied: { actions: ['dashboard.analytics.view'], access: false },
      inactive: { actions: ['dashboard.analytics.view'], active: false },
    }, scope: new Set(['manager:l1', 'admin:l1', 'employee:l1', 'denied:l1']) });
    expect(await resolver.dashboardObservers(tx, { eventType: 'lead.activity_added', actorId: 'employee', leadId: 'l1' })).toEqual(['manager', 'admin']);
    expect(authorization.snapshot).toHaveBeenCalledWith('manager', undefined, tx);
    expect(access.buildLeadWhereForUser).toHaveBeenCalledWith({}, expect.objectContaining({ id: 'manager' }), { includeGrants: false, db: tx });
    expect(tx.user.findMany.mock.calls[0][0].where).toMatchObject({ isActive: true, isSystemAccount: false, salesCrmMember: { is: { state: 'ACTIVE' } } });
  });
});
