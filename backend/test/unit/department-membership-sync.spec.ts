/**
 * DepartmentMembershipSyncService: User.departmentId is authoritative; UserDepartmentMembership / UserRoleAssignment are its
 * projection. An in-memory organisation with real transaction semantics (a failure restores the snapshot) stands in for the database.
 */
import 'reflect-metadata';
import { readFileSync } from 'fs';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { DepartmentMembershipSyncService } from '../../src/modules/core/hierarchy/department-membership-sync.service';
import { OperationalAction } from '../../src/common/services/event-logger.service';
import { assertLoopback, parseArgs, reconcile } from '../../scripts/department-membership-reconcile';

const SD = 'd-sd';
const CT = 'd-ct';
const OPS = 'd-ops';
const QC = 'd-qc';
const DEPTS: Record<string, string> = { [SD]: 'Sales & Delivery', [CT]: 'Corporate Training', [OPS]: 'Company / Operations', [QC]: 'QC Team' };
const ROLES: Record<string, string> = { EMP: 'EMPLOYEE', MGR: 'MANAGER', TL: 'TEAM_LEAD', ADM: 'SUPER_ADMIN' };

interface World {
  users: Record<string, any>;
  memberships: any[];
  assignments: any[];
  lines: any[];
  events: any[];
  managerDeptAccess: any[];
}

/** Smita's real starting state plus the people around her. */
function seed(): World {
  const user = (id: string, name: string, departmentId: string | null, roleId: string, extra: Record<string, unknown> = {}) => ({ id, name, email: `${id}@x.test`, departmentId, roleId, isActive: true, isSystemAccount: false, reportingManager: null, designation: null, password: `HASH-${id}`, ...extra });
  return {
    users: {
      smita: user('smita', 'Smita M', SD, 'EMP', { designation: 'Training Coordinator', reportingManager: 'Kunal Demoson' }),
      suresh: user('suresh', 'Suresh Demophal', SD, 'TL'),
      tarun: user('tarun', 'Tarun Mockname', OPS, 'MGR'),
      varsha: user('varsha', 'Varsha', CT, 'EMP', { reportingManager: 'Kunal Demoson' }),
      kunal: user('kunal', 'Kunal Demoson', CT, 'MGR'),
      boss: user('boss', 'Sudhir SuperAdmin', OPS, 'ADM'),
      system: user('system', 'Deleted account', null, 'EMP', { isSystemAccount: true }),
    },
    memberships: [
      { id: 'm-smita-ct', userId: 'smita', departmentId: CT, isPrimary: true, isDepartmentLead: false },
      { id: 'm-suresh-sd', userId: 'suresh', departmentId: SD, isPrimary: true, isDepartmentLead: false },
      { id: 'm-tarun-ops', userId: 'tarun', departmentId: OPS, isPrimary: true, isDepartmentLead: false },
      { id: 'm-tarun-qc', userId: 'tarun', departmentId: QC, isPrimary: false, isDepartmentLead: true },
      { id: 'm-varsha-ct', userId: 'varsha', departmentId: CT, isPrimary: true, isDepartmentLead: false },
      { id: 'm-kunal-ct', userId: 'kunal', departmentId: CT, isPrimary: true, isDepartmentLead: false },
    ],
    assignments: [
      { id: 'a-smita', userId: 'smita', roleId: 'EMP', departmentId: CT, teamId: null, isPrimary: true },
      { id: 'a-suresh', userId: 'suresh', roleId: 'TL', departmentId: SD, teamId: null, isPrimary: true },
      { id: 'a-varsha', userId: 'varsha', roleId: 'EMP', departmentId: CT, teamId: null, isPrimary: true },
    ],
    lines: [
      { id: 'l-smita', subjectUserId: 'smita', supervisorId: 'varsha', departmentId: CT, scopeKey: 'PRIMARY' },
      { id: 'l-suresh', subjectUserId: 'suresh', supervisorId: 'tarun', departmentId: SD, scopeKey: 'PRIMARY' },
      { id: 'l-varsha', subjectUserId: 'varsha', supervisorId: 'kunal', departmentId: CT, scopeKey: 'PRIMARY' },
    ],
    events: [],
    managerDeptAccess: [{ id: 'mda-tarun-sd', managerId: 'tarun', departmentId: SD }],
  };
}

/** A database whose `$transaction` snapshots the world and restores it when the callback throws. */
function database(world: World, hooks: { failAudit?: boolean; deleteCount?: number } = {}) {
  const match = (row: any, where: any): boolean => Object.entries(where ?? {}).every(([key, value]) => {
    if (key === 'NOT') return !match(row, value);
    return row[key] === value;
  });
  const writes: string[] = [];
  let seq = 0;
  const db: any = {
    $queryRaw: jest.fn(async () => []),
    user: {
      findUnique: jest.fn(async ({ where }: any) => {
        const u = world.users[where.id];
        return u ? { ...u, role: { name: ROLES[u.roleId] }, department: u.departmentId ? { name: DEPTS[u.departmentId] } : null } : null;
      }),
      update: jest.fn(async ({ where, data }: any) => { writes.push('user.update'); Object.assign(world.users[where.id], data); return world.users[where.id]; }),
    },
    department: { findUnique: jest.fn(async ({ where }: any) => (DEPTS[where.id] ? { id: where.id, name: DEPTS[where.id] } : null)) },
    userDepartmentMembership: {
      findMany: jest.fn(async ({ where }: any) => world.memberships.filter((m) => m.userId === where.userId).map((m) => ({ ...m, department: { name: DEPTS[m.departmentId] } }))),
      create: jest.fn(async ({ data }: any) => {
        if (world.memberships.some((m) => m.userId === data.userId && m.departmentId === data.departmentId)) throw new Error('unique (userId, departmentId)');
        writes.push('membership.create'); world.memberships.push({ ...data }); return data;
      }),
      updateMany: jest.fn(async ({ where, data }: any) => { const rows = world.memberships.filter((m) => match(m, where)); writes.push('membership.update'); rows.forEach((r) => Object.assign(r, data)); return { count: rows.length }; }),
      deleteMany: jest.fn(async ({ where }: any) => {
        if (hooks.deleteCount !== undefined) return { count: hooks.deleteCount };
        const rows = world.memberships.filter((m) => match(m, where)); writes.push('membership.delete');
        world.memberships = world.memberships.filter((m) => !rows.includes(m)); return { count: rows.length };
      }),
    },
    userRoleAssignment: {
      findMany: jest.fn(async ({ where }: any) => world.assignments.filter((a) => a.userId === where.userId).map((a) => ({ ...a, role: { name: ROLES[a.roleId] }, department: a.departmentId ? { name: DEPTS[a.departmentId] } : null }))),
      updateMany: jest.fn(async ({ where, data }: any) => { const rows = world.assignments.filter((a) => match(a, where)); writes.push('assignment.update'); rows.forEach((r) => Object.assign(r, data)); return { count: rows.length }; }),
      create: jest.fn(async ({ data }: any) => { writes.push('assignment.create'); world.assignments.push({ ...data }); return data; }),
    },
    organizationReportingLine: {
      findUnique: jest.fn(async ({ where }: any) => {
        const key = where.subjectUserId_scopeKey;
        const line = world.lines.find((l) => l.subjectUserId === key.subjectUserId && l.scopeKey === key.scopeKey);
        return line ? { ...line, supervisor: { name: world.users[line.supervisorId]?.name }, department: line.departmentId ? { name: DEPTS[line.departmentId] } : null } : null;
      }),
      create: jest.fn(async ({ data }: any) => { writes.push('line.create'); world.lines.push({ ...data }); return data; }),
      updateMany: jest.fn(async ({ where, data }: any) => { const rows = world.lines.filter((l) => match(l, where)); writes.push('line.update'); rows.forEach((r) => Object.assign(r, data)); return { count: rows.length }; }),
    },
    operationalEvent: {
      create: jest.fn(async ({ data }: any) => {
        if (hooks.failAudit) throw new Error('audit store down');
        writes.push('audit'); const row = { id: `evt-${++seq}`, ...data }; world.events.push(row); return { id: row.id };
      }),
    },
    $transaction: jest.fn(async (callback: any) => {
      const snapshot = JSON.parse(JSON.stringify(world));
      try { return await callback(db); } catch (error) { Object.assign(world, snapshot); writes.push('ROLLBACK'); throw error; }
    }),
  };
  return { db, writes };
}

const service = new DepartmentMembershipSyncService();
const META = { actorId: 'boss', reason: 'Align the organisation projection with the approved department.', operation: 'TEST' };
const run = (world: World, userId: string, reporting?: any, hooks?: any) => { const { db, writes } = database(world, hooks); return { db, writes, result: db.$transaction((tx: any) => service.sync(tx, userId, META, reporting)) }; };
const primaries = (world: World, userId: string) => world.memberships.filter((m) => m.userId === userId && m.isPrimary);

describe('service invariants', () => {
  it('creates the matching primary membership when none exists (a new user)', async () => {
    const world = seed();
    world.users.smita.departmentId = SD; world.memberships = world.memberships.filter((m) => m.userId !== 'smita'); world.assignments = world.assignments.filter((a) => a.userId !== 'smita');
    const { result } = run(world, 'smita');
    expect((await result).applied).toBe(true);
    expect(world.memberships.filter((m) => m.userId === 'smita')).toEqual([expect.objectContaining({ departmentId: SD, isPrimary: true })]);
    expect(world.assignments.filter((a) => a.userId === 'smita')).toEqual([expect.objectContaining({ roleId: 'EMP', departmentId: SD, isPrimary: true, teamId: null })]);
  });

  it('removes the stale primary instead of demoting it, leaving exactly one primary', async () => {
    const world = seed();
    const { result } = run(world, 'smita');
    const out = await result;
    expect(out.membership.removeStalePrimary).toEqual([{ id: 'm-smita-ct', departmentName: 'Corporate Training' }]);
    expect(primaries(world, 'smita')).toEqual([expect.objectContaining({ departmentId: SD })]);
    expect(world.memberships.some((m) => m.userId === 'smita' && m.departmentId === CT)).toBe(false);
  });

  it('promotes an existing non-primary row of the new department without duplicating it', async () => {
    const world = seed();
    world.memberships.push({ id: 'm-smita-sd', userId: 'smita', departmentId: SD, isPrimary: false, isDepartmentLead: false });
    await run(world, 'smita').result;
    expect(world.memberships.filter((m) => m.userId === 'smita')).toEqual([expect.objectContaining({ id: 'm-smita-sd', departmentId: SD, isPrimary: true })]);
  });

  it('preserves legitimate non-primary secondary memberships (and a lead flag)', async () => {
    const world = seed();
    world.users.tarun.departmentId = SD; // his authoritative department moves; QC stays as a matrix membership
    await run(world, 'tarun').result;
    expect(world.memberships.filter((m) => m.userId === 'tarun').map((m) => [m.departmentId, m.isPrimary, m.isDepartmentLead]).sort()).toEqual([[QC, false, true], [SD, true, false]].sort());
  });

  it('never leaves two primaries, even when the user starts with an unrelated primary and a secondary', async () => {
    const world = seed();
    world.users.tarun.departmentId = SD;
    await run(world, 'tarun').result;
    expect(primaries(world, 'tarun')).toHaveLength(1);
  });

  it('moves the primary role assignment to the new department without duplicating it, keeping the canonical role', async () => {
    const world = seed();
    await run(world, 'smita').result;
    const mine = world.assignments.filter((a) => a.userId === 'smita');
    expect(mine).toEqual([{ id: 'a-smita', userId: 'smita', roleId: 'EMP', departmentId: SD, teamId: null, isPrimary: true }]);
    expect(world.users.smita.roleId).toBe('EMP');
  });

  it('leaves team-scoped and non-primary role assignments alone', async () => {
    const world = seed();
    world.assignments.push({ id: 'a-team', userId: 'smita', roleId: 'EMP', departmentId: CT, teamId: 'team-1', isPrimary: false });
    await run(world, 'smita').result;
    expect(world.assignments.find((a) => a.id === 'a-team')).toEqual({ id: 'a-team', userId: 'smita', roleId: 'EMP', departmentId: CT, teamId: 'team-1', isPrimary: false });
  });

  it('an already aligned user is a no-op: no write and no audit event', async () => {
    const world = seed();
    const before = JSON.stringify(world);
    const { writes, result } = run(world, 'suresh');
    const out = await result;
    expect(out).toMatchObject({ applied: false, changed: false, auditEventId: null });
    expect(writes).toEqual([]);
    expect(JSON.stringify(world)).toBe(before);
  });

  it('is idempotent: the second run writes nothing', async () => {
    const world = seed();
    await run(world, 'smita').result;
    const after = JSON.stringify(world);
    const second = run(world, 'smita');
    expect((await second.result).applied).toBe(false);
    expect(second.writes).toEqual([]);
    expect(JSON.stringify(world)).toBe(after);
  });

  it('writes ONE typed audit event holding only the facts of the change', async () => {
    const world = seed();
    await run(world, 'smita').result;
    expect(world.events).toHaveLength(1);
    const event = world.events[0];
    expect(event).toMatchObject({ actorId: 'boss', entityType: 'User', entityId: 'smita', action: 'DEPARTMENT_MEMBERSHIP_SYNCED', fromState: 'Corporate Training', toState: 'Sales & Delivery' });
    expect(OperationalAction.DEPARTMENT_MEMBERSHIP_SYNCED).toBe('DEPARTMENT_MEMBERSHIP_SYNCED');
    expect(Object.keys(event.metadata).sort()).toEqual(['newDepartment', 'operation', 'previousDepartment', 'primaryMembership', 'reason', 'reportingLine', 'reportingManager', 'roleAssignment', 'user']);
    expect(event.metadata.primaryMembership).toEqual({ created: 'Sales & Delivery', promoted: null, removed: ['Corporate Training'] });
    expect(event.metadata.roleAssignment).toEqual({ action: 'MOVE', fromDepartment: 'Corporate Training', toDepartment: 'Sales & Delivery' });
    expect(JSON.stringify(event)).not.toMatch(/HASH|password|designation|Training Coordinator/);
  });

  it('rolls EVERYTHING back when the audit write fails', async () => {
    const world = seed();
    const before = JSON.stringify(world);
    const { writes, result } = run(world, 'smita', undefined, { failAudit: true });
    await expect(result).rejects.toThrow('audit store down');
    expect(JSON.stringify(world)).toBe(before);
    expect(writes).toContain('ROLLBACK');
  });

  it('a conflicting concurrent change (a row vanished) throws and leaves no partial state', async () => {
    const world = seed();
    const before = JSON.stringify(world);
    const { result } = run(world, 'smita', undefined, { deleteCount: 0 });
    await expect(result).rejects.toBeInstanceOf(ConflictException);
    await expect(run(seed(), 'smita', undefined, { deleteCount: 0 }).result).rejects.toMatchObject({ response: { code: 'DEPARTMENT_SYNC_CONFLICT' } });
    expect(JSON.stringify(world)).toBe(before);
  });

  it('rejects a system account and an unknown department', async () => {
    const world = seed();
    world.users.system.departmentId = SD;
    await expect(run(world, 'system').result).rejects.toBeInstanceOf(BadRequestException);
    const bad = seed();
    bad.users.smita.departmentId = 'd-gone';
    await expect(run(bad, 'smita').result).rejects.toBeInstanceOf(BadRequestException);
    await expect(run(seed(), 'nobody').result).rejects.toThrow(/not found/i);
  });

  it('refuses ambiguity and writes nothing: two stale primaries, or two primary role assignments', async () => {
    const twoPrimaries = seed();
    twoPrimaries.memberships.push({ id: 'm-smita-ops', userId: 'smita', departmentId: OPS, isPrimary: true, isDepartmentLead: false });
    const before = JSON.stringify(twoPrimaries);
    await expect(run(twoPrimaries, 'smita').result).rejects.toMatchObject({ response: { code: 'DEPARTMENT_SYNC_REFUSED' } });
    expect(JSON.stringify(twoPrimaries)).toBe(before);
    const twoRoles = seed();
    twoRoles.assignments.push({ id: 'a-extra', userId: 'smita', roleId: 'EMP', departmentId: OPS, teamId: null, isPrimary: true });
    await expect(run(twoRoles, 'smita').result).rejects.toMatchObject({ response: { code: 'DEPARTMENT_SYNC_REFUSED' } });
  });

  it('a person with no department has nothing to align, and nothing is removed', async () => {
    const world = seed();
    world.users.smita.departmentId = null;
    const before = JSON.stringify(world);
    expect((await run(world, 'smita').result).applied).toBe(false);
    expect(JSON.stringify(world)).toBe(before);
  });

  it('a preview (plan) is read-only', async () => {
    const world = seed();
    const before = JSON.stringify(world);
    const { db, writes } = database(world);
    const plan = await service.plan(db, 'smita');
    expect(plan.changed).toBe(true);
    expect(writes).toEqual([]);
    expect(JSON.stringify(world)).toBe(before);
  });
});

describe('Smita: the approved organisation state, through the generic service with explicit reporting inputs', () => {
  const reporting = { supervisorUserId: 'suresh', reportingManagerName: 'Tarun Mockname' };

  it('applies membership, role assignment, supervisor and reporting manager together', async () => {
    const world = seed();
    const out = await run(world, 'smita', reporting).result;
    expect(out.reporting.line).toMatchObject({ action: 'UPDATE', fromSupervisor: 'Varsha', toSupervisor: 'Suresh Demophal', fromDepartment: 'Corporate Training', toDepartment: 'Sales & Delivery' });
    expect(world.memberships.filter((m) => m.userId === 'smita')).toEqual([expect.objectContaining({ departmentId: SD, isPrimary: true })]);
    expect(world.lines.filter((l) => l.subjectUserId === 'smita')).toEqual([expect.objectContaining({ supervisorId: 'suresh', departmentId: SD, scopeKey: 'PRIMARY' })]); // one PRIMARY line, never a duplicate
    expect(world.users.smita.reportingManager).toBe('Tarun Mockname');
    expect(world.events[0].metadata.reportingLine).toMatchObject({ toSupervisor: 'Suresh Demophal' });
    expect(world.events[0].metadata.reportingManager).toEqual({ from: 'Kunal Demoson', to: 'Tarun Mockname' });
  });

  it('keeps every protected field: role, designation, department, credentials, active state', async () => {
    const world = seed();
    const before = { ...world.users.smita };
    await run(world, 'smita', reporting).result;
    const after = world.users.smita;
    for (const field of ['roleId', 'designation', 'departmentId', 'password', 'email', 'isActive', 'name']) expect(after[field]).toEqual((before as any)[field]);
    expect(after.reportingManager).toBe('Tarun Mockname'); // the only user-row field that changes
  });

  it('changes only Smita: every other person, membership, assignment, line and manager mapping is untouched', async () => {
    const world = seed();
    const others = (w: World) => JSON.stringify({
      users: Object.fromEntries(Object.entries(w.users).filter(([id]) => id !== 'smita')),
      memberships: w.memberships.filter((m) => m.userId !== 'smita'),
      assignments: w.assignments.filter((a) => a.userId !== 'smita'),
      lines: w.lines.filter((l) => l.subjectUserId !== 'smita'),
      managerDeptAccess: w.managerDeptAccess,
    });
    const before = others(world);
    await run(world, 'smita', reporting).result;
    expect(others(world)).toBe(before);
  });

  it('a second run, with the same inputs, is a no-op', async () => {
    const world = seed();
    await run(world, 'smita', reporting).result;
    const after = JSON.stringify(world);
    const second = run(world, 'smita', reporting);
    expect((await second.result).applied).toBe(false);
    expect(second.writes).toEqual([]);
    expect(JSON.stringify(world)).toBe(after);
  });

  it('refuses a supervisor cycle and an invalid supervisor, writing nothing', async () => {
    const cycle = seed();
    cycle.lines.push({ id: 'l-suresh2', subjectUserId: 'suresh', supervisorId: 'smita', departmentId: SD, scopeKey: 'SIDE' }); // not PRIMARY: ignored
    cycle.lines = cycle.lines.map((l) => (l.id === 'l-suresh' ? { ...l, supervisorId: 'smita' } : l)); // Suresh already reports to Smita
    await expect(run(cycle, 'smita', reporting).result).rejects.toMatchObject({ response: { code: 'DEPARTMENT_SYNC_REFUSED' } });
    const inactive = seed();
    inactive.users.suresh.isActive = false;
    await expect(run(inactive, 'smita', reporting).result).rejects.toBeInstanceOf(ConflictException);
    await expect(run(seed(), 'smita', { supervisorUserId: 'smita' }).result).rejects.toBeInstanceOf(ConflictException);
  });

  it('creates the PRIMARY line only when there is none, never a second one', async () => {
    const world = seed();
    world.lines = world.lines.filter((l) => l.subjectUserId !== 'smita');
    await run(world, 'smita', reporting).result;
    expect(world.lines.filter((l) => l.subjectUserId === 'smita' && l.scopeKey === 'PRIMARY')).toHaveLength(1);
  });
});

describe('membership is never an access source', () => {
  it('no authorization code reads the membership or role-assignment tables', () => {
    const files = [
      '../../src/modules/business/sales-crm/access/sales-crm-entitlement.ts',
      '../../src/modules/business/sales-crm/access/sales-crm-authorization.service.ts',
      '../../src/modules/business/sales-crm/access/sales-crm-access.guard.ts',
      '../../src/common/services/sales-access.service.ts',
      '../../src/common/services/access-policy.service.ts',
    ];
    for (const file of files) expect(readFileSync(require.resolve(file), 'utf8')).not.toMatch(/userDepartmentMembership|departmentMemberships|userRoleAssignment|roleAssignments/);
  });

  it('the service never touches manager department access, CRM membership or CRM profiles', () => {
    const code = readFileSync(require.resolve('../../src/modules/core/hierarchy/department-membership-sync.service.ts'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    expect(code).not.toMatch(/managerDeptAccess|salesCrm|ManagerDept|accessProfile|\.password|designation/);
  });
});

describe('reconciliation tool', () => {
  it('dry run is the default; apply needs one user and a reason; there is no bulk or remote option', () => {
    expect(parseArgs([]).apply).toBe(false);
    expect(() => parseArgs(['--apply'])).toThrow(/exactly one --user/);
    expect(() => parseArgs(['--apply', '--user', 'a@x.test'])).toThrow(/--reason/);
    expect(parseArgs(['--apply', '--user', 'a@x.test', '--reason', 'why']).apply).toBe(true);
    for (const flag of ['--all', '--bulk', '--allow-remote', '--password=x']) expect(() => parseArgs([flag])).toThrow(/refused option/);
    expect(() => parseArgs(['--supervisor', 's@x.test'])).toThrow(/need --user/);
  });

  it('refuses a non-loopback database', () => {
    expect(assertLoopback('postgresql://u:p@127.0.0.1:5433/db')).toBe('127.0.0.1');
    expect(() => assertLoopback('postgresql://u:p@db.example.com/db')).toThrow(/not a loopback/);
    expect(() => assertLoopback('')).toThrow(/missing/);
  });

  const toolPrisma = (world: World) => {
    const { db } = database(world);
    const findMany = jest.fn(async ({ where }: any = {}) => {
      if (where?.OR) { const sel = where.OR[0].id; return Object.values(world.users).filter((u: any) => u.id === sel || u.email.toLowerCase() === String(where.OR[1].email.equals).toLowerCase()).map((u: any) => ({ id: u.id, email: u.email, name: u.name, isSystemAccount: u.isSystemAccount })); }
      if (where?.email) return Object.values(world.users).filter((u: any) => u.email.toLowerCase() === where.email.equals.toLowerCase()).map((u: any) => ({ id: u.id, isActive: u.isActive, isSystemAccount: u.isSystemAccount, role: { name: ROLES[u.roleId] } }));
      return Object.values(world.users).filter((u: any) => !u.isSystemAccount && u.departmentId).map((u: any) => ({ id: u.id }));
    });
    db.user.findMany = findMany;
    return db;
  };

  it('a dry run writes nothing and reports the exact plan', async () => {
    const world = seed(); const before = JSON.stringify(world);
    const prisma = toolPrisma(world);
    const report = await reconcile(prisma, service, parseArgs(['--user', 'smita@x.test', '--supervisor', 'suresh@x.test', '--reporting-manager', 'Tarun Mockname']));
    expect(report.mode).toBe('DRY_RUN');
    expect(report.plans[0].changed).toBe(true);
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(JSON.stringify(world)).toBe(before);
  });

  it('the survey of every user is read-only and reports other inconsistencies without applying them', async () => {
    const world = seed(); world.users.mina = { id: 'mina', name: 'Mina', email: 'mina@x.test', departmentId: SD, roleId: 'EMP', isActive: true, isSystemAccount: false, reportingManager: null };
    const before = JSON.stringify(world);
    const report = await reconcile(toolPrisma(world), service, parseArgs([]));
    expect(report.plans.map((p) => p.userName).sort()).toEqual(['Mina', 'Smita M', 'Varsha'].filter((n) => n !== 'Varsha').sort().concat([]).length ? expect.arrayContaining(['Mina', 'Smita M']) : []);
    expect(JSON.stringify(world)).toBe(before);
  });

  it('apply writes only the selected person, through the service, and a second apply plans nothing', async () => {
    const world = seed();
    const prisma = toolPrisma(world);
    const args = parseArgs(['--user', 'smita@x.test', '--apply', '--reason', 'approved', '--actor-email', 'boss@x.test', '--supervisor', 'suresh@x.test', '--reporting-manager', 'Tarun Mockname']);
    const first = await reconcile(prisma, service, args);
    expect(first.applied).toEqual([{ user: 'smita@x.test', auditEventId: expect.any(String), applied: true }]);
    expect(world.events).toHaveLength(1);
    const second = await reconcile(prisma, service, args);
    expect(second.applied).toEqual([]);
    expect(second.plans[0].changed).toBe(false);
    expect(world.events).toHaveLength(1);
    expect(world.memberships.find((m) => m.userId === 'varsha')).toMatchObject({ departmentId: CT, isPrimary: true });
  });

  it('exits non-zero (a blocker) on ambiguity and writes nothing', async () => {
    const world = seed();
    world.memberships.push({ id: 'm-x', userId: 'smita', departmentId: OPS, isPrimary: true, isDepartmentLead: false });
    const before = JSON.stringify(world);
    const report = await reconcile(toolPrisma(world), service, parseArgs(['--user', 'smita@x.test', '--apply', '--reason', 'approved', '--actor-email', 'boss@x.test']));
    expect(report.blockers.join('|')).toMatch(/AMBIGUOUS_PRIMARY/);
    expect(report.applied).toEqual([]);
    expect(JSON.stringify(world)).toBe(before);
  });

  it('refuses an actor who is not an active administrator', async () => {
    const world = seed();
    const report = await reconcile(toolPrisma(world), service, parseArgs(['--user', 'smita@x.test', '--apply', '--reason', 'approved', '--actor-email', 'suresh@x.test']));
    expect(report.blockers.join('|')).toMatch(/actor must be/);
    expect(world.events).toEqual([]);
  });

  it('never invokes the old D2 backfill', () => {
    const source = readFileSync(require.resolve('../../scripts/department-membership-reconcile.ts'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    expect(source).not.toMatch(/backfill-d2|AppModule|NestFactory/);
  });
});
