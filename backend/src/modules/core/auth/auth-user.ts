import { resolveApexPosition } from '../users/user-position';

/**
 * The only user fields login and /auth/me send to the browser, which keeps
 * them in localStorage. Every field here is read by the frontend; pay, bank,
 * government ID, personal and lifecycle columns are deliberately absent.
 * Add a field only when a screen needs it from the signed-in user.
 */
export const AUTH_USER_FIELDS = [
  'id', 'email', 'name', 'avatar', 'photoUrl', 'bio', 'designation', 'mustChangePassword', 'isActive',
  'roleId', 'departmentId', 'employeeId', 'reportingManager', 'currentStatus',
] as const;

type Row = Record<string, unknown> & {
  designation?: string | null;
  role?: { id: string; name: string; level: number } | null;
  department?: { id: string; name: string; color: string } | null;
};

export function toAuthUser(user: Row) {
  const out: Record<string, unknown> = {};
  for (const k of AUTH_USER_FIELDS) out[k] = user[k] ?? null;
  out.role = user.role ? { id: user.role.id, name: user.role.name, level: user.role.level } : null;
  out.department = user.department ? { id: user.department.id, name: user.department.name, color: user.department.color } : null;
  out.position = resolveApexPosition(user);
  return out;
}
