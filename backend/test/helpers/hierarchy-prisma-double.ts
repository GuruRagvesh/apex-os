/**
 * In-memory Prisma double for HierarchyApprovalService (owner rule, 9 Dec 2026):
 * Team Leads come from Teams (any role), Department Heads from ManagerDeptAccess.
 *
 * Users may carry `teamMemberships: [{ team: { teamLeadId } }]` (as the real include does);
 * `heads` lists Department Heads; `leaveToday` lists people on approved leave today.
 */
export function hierarchyPrismaDouble(
  users: any[],
  opts: { heads?: { departmentId: string; managerId: string }[]; leaveToday?: string[] } = {},
) {
  const byId = (id: string) => users.find((u) => u.id === id) ?? null;
  const matchRole = (u: any, role: any) => {
    if (!role?.name) return true;
    const names = role.name.in ?? [role.name];
    return names.includes(u.role?.name);
  };
  const filter = (where: any = {}) => {
    let pool = users;
    if (where.id?.in) pool = pool.filter((u) => where.id.in.includes(u.id));
    else if (typeof where.id === 'string') pool = pool.filter((u) => u.id === where.id);
    if (where.id?.not !== undefined) pool = pool.filter((u) => u.id !== where.id.not);
    if (where.employeeId !== undefined) pool = pool.filter((u) => u.employeeId === where.employeeId);
    if (where.isActive !== undefined) pool = pool.filter((u) => u.isActive === where.isActive);
    if (where.departmentId !== undefined) pool = pool.filter((u) => u.departmentId === where.departmentId);
    if (where.role) pool = pool.filter((u) => matchRole(u, where.role));
    return pool;
  };
  return {
    user: {
      findUnique: jest.fn(async ({ where }: any) => byId(where.id)),
      findFirst: jest.fn(async ({ where }: any) => filter(where)[0] ?? null),
      findMany: jest.fn(async ({ where }: any = {}) => filter(where)),
    },
    teamMember: {
      findMany: jest.fn(async ({ where }: any) => (byId(where.userId)?.teamMemberships ?? [])
        .map((m: any) => m?.team?.teamLeadId)
        .filter(Boolean)
        .map((leadId: string) => ({ team: { departmentId: byId(leadId)?.departmentId ?? null, teamLead: byId(leadId) } }))
        .filter((m: any) => m.team.teamLead)),
    },
    team: {
      count: jest.fn(async ({ where }: any) => users.filter((u) => (u.teamMemberships ?? []).some((m: any) => m?.team?.teamLeadId === where.teamLeadId)).length),
    },
    managerDeptAccess: {
      findMany: jest.fn(async ({ where }: any) => (opts.heads ?? [])
        .filter((h) => h.departmentId === where.departmentId)
        .map((h) => ({ manager: byId(h.managerId) }))
        .filter((h) => h.manager?.isActive)),
    },
    leaveRequest: {
      findMany: jest.fn(async ({ where }: any) => (opts.leaveToday ?? [])
        .filter((id) => !where?.userId?.in || where.userId.in.includes(id))
        .map((userId) => ({ userId }))),
    },
  } as any;
}
