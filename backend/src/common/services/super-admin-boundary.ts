import { ForbiddenException } from '@nestjs/common';

// Only a Super Admin may grant the Super Admin role, or change the access of a
// Super Admin account (role, active state, password, login email, archive,
// delete). Without this an ADMIN could promote themselves, or reset the Super
// Admin's password and sign in as them. The Transfer workflow has the same rule
// (transfer.service.ts); this covers the direct user-management routes.

// Prisma client or transaction; only role and user lookups are used.
type Db = { role: { findUnique: (args: any) => Promise<any> }; user: { findUnique: (args: any) => Promise<any> } };

export const SUPER_ADMIN_ONLY = 'SUPER_ADMIN_ONLY';

async function roleNameOfActor(db: Db, actor: { id?: string; role?: any } | string | undefined | null): Promise<string> {
  if (!actor) return '';
  if (typeof actor !== 'string') {
    const role = typeof actor.role === 'string' ? actor.role : actor.role?.name;
    if (role) return role;
    if (!actor.id) return '';
    actor = actor.id;
  }
  const row = await db.user.findUnique({ where: { id: actor }, select: { role: { select: { name: true } } } });
  return row?.role?.name ?? '';
}

export async function assertSuperAdminBoundary(
  db: Db,
  actor: { id?: string; role?: any } | string | undefined | null,
  check: { grantRoleId?: unknown; targetUserId?: string },
): Promise<void> {
  const grantsSuperAdmin = typeof check.grantRoleId === 'string' && check.grantRoleId
    ? (await db.role.findUnique({ where: { id: check.grantRoleId }, select: { name: true } }))?.name === 'SUPER_ADMIN'
    : false;
  const targetIsSuperAdmin = check.targetUserId
    ? (await db.user.findUnique({ where: { id: check.targetUserId }, select: { role: { select: { name: true } } } }))?.role?.name === 'SUPER_ADMIN'
    : false;
  if (!grantsSuperAdmin && !targetIsSuperAdmin) return;
  if ((await roleNameOfActor(db, actor)) === 'SUPER_ADMIN') return;
  throw new ForbiddenException({
    code: SUPER_ADMIN_ONLY,
    message: grantsSuperAdmin
      ? 'Only a Super Admin can grant the Super Admin role.'
      : 'Only a Super Admin can change a Super Admin account.',
  });
}
