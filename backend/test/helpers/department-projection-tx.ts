/**
 * Gives a hand-built transaction double the organisation-projection tables that the canonical User writers now touch in the SAME
 * transaction (DepartmentMembershipSyncService). It behaves like an organisation that starts empty, so existing writer tests keep
 * testing what they test, and the projection the writer produced can be asserted through the returned rows.
 */
export function addDepartmentProjection(tx: any, initial: { departmentId?: string | null; roleId?: string; name?: string } = {}) {
  const state = { departmentId: initial.departmentId ?? null, roleId: initial.roleId ?? 'role-test', name: initial.name ?? 'Test User' };
  const memberships: any[] = [];
  const assignments: any[] = [];
  const lines: any[] = [];
  const track = (original: any) => jest.fn(async (args: any) => {
    const out = original ? await original(args) : args?.data ?? {};
    const data = args?.data ?? {};
    if ('departmentId' in data) state.departmentId = data.departmentId ?? null;
    if ('roleId' in data) state.roleId = data.roleId;
    if (typeof data.name === 'string') state.name = data.name;
    return out;
  });
  tx.user = tx.user ?? {};
  tx.user.create = track(tx.user.create);
  tx.user.update = track(tx.user.update);
  const baseFindUnique = tx.user.findUnique;
  tx.user.findUnique = jest.fn(async (args: any) => {
    const select = args?.select ?? {};
    // The synchronization service reads the person with these relations; any other read keeps the test's own behaviour.
    if (select.role && select.department && select.isSystemAccount) {
      return { id: args.where.id, name: state.name, departmentId: state.departmentId, roleId: state.roleId, isSystemAccount: false, reportingManager: null, role: { name: 'ROLE' }, department: state.departmentId ? { name: 'Department' } : null };
    }
    if (select.departmentId && select.roleId && Object.keys(select).length === 2) return { departmentId: state.departmentId, roleId: state.roleId };
    return baseFindUnique ? baseFindUnique(args) : null;
  });
  const baseDepartment = tx.department?.findUnique;
  tx.department = { ...(tx.department ?? {}), findUnique: jest.fn(async (args: any) => (baseDepartment ? { ...(await baseDepartment(args)), name: 'Department' } : { id: args.where.id, name: 'Department' })) };
  tx.userDepartmentMembership = {
    findMany: jest.fn(async () => memberships.map((m) => ({ ...m, department: { name: 'Department' } }))),
    create: jest.fn(async ({ data }: any) => { memberships.push({ ...data }); return data; }),
    updateMany: jest.fn(async () => ({ count: 1 })),
    deleteMany: jest.fn(async () => ({ count: 1 })),
  };
  tx.userRoleAssignment = {
    findMany: jest.fn(async () => assignments.map((a) => ({ ...a, role: { name: 'ROLE' }, department: { name: 'Department' } }))),
    create: jest.fn(async ({ data }: any) => { assignments.push({ ...data }); return data; }),
    updateMany: jest.fn(async () => ({ count: 1 })),
  };
  tx.organizationReportingLine = { findUnique: jest.fn(async () => null), create: jest.fn(), updateMany: jest.fn() };
  const baseEvent = tx.operationalEvent?.create;
  tx.operationalEvent = { ...(tx.operationalEvent ?? {}), create: jest.fn(async (args: any) => (baseEvent ? baseEvent(args) : { id: 'event-1' })) };
  tx.$queryRaw = tx.$queryRaw ?? jest.fn().mockResolvedValue([]);
  return { memberships, assignments, lines, state };
}

/** The synchronization audit events a writer produced (the writer's own events are not counted). */
export const syncEvents = (tx: any) => (tx.operationalEvent.create.mock.calls as any[]).map((c) => c[0].data).filter((d) => d.action === 'DEPARTMENT_MEMBERSHIP_SYNCED');
