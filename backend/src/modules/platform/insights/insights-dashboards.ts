/**
 * The ten insights dashboards and who may open them.
 *
 * The dashboards are always on (owner decision, 24 Nov 2026: the switches were
 * removed). Who may open each is decided only here, by the reader's role, and
 * enforced on the server (InsightsAccessService.assertMayRead: 403).
 */
export type DashboardKey =
  | 'attendance'
  | 'leave'
  | 'workday'
  | 'tickets'
  | 'projects'
  | 'people'
  | 'assets'
  | 'sales'
  | 'company'
  | 'dataHealth';

/** SELF = employees and interns; TEAM = team leads and managers; COMPANY = HR flag, admins; ADMIN = admins only. */
export type ReaderKind = 'SELF' | 'TEAM' | 'COMPANY' | 'ADMIN';

export const DASHBOARDS: Record<DashboardKey, { readers: ReaderKind[] }> = {
  // Employees open "My attendance" only; the team pages check the audience again.
  attendance: { readers: ['SELF', 'TEAM', 'COMPANY', 'ADMIN'] },
  leave: { readers: ['TEAM', 'COMPANY', 'ADMIN'] },
  workday: { readers: ['TEAM', 'COMPANY', 'ADMIN'] },
  tickets: { readers: ['TEAM', 'COMPANY', 'ADMIN'] },
  projects: { readers: ['TEAM', 'COMPANY', 'ADMIN'] },
  people: { readers: ['COMPANY', 'ADMIN'] },
  assets: { readers: ['COMPANY', 'ADMIN'] },
  dataHealth: { readers: ['COMPANY', 'ADMIN'] },
  sales: { readers: ['ADMIN'] },
  company: { readers: ['ADMIN'] },
};

export const DASHBOARD_KEYS = Object.keys(DASHBOARDS) as DashboardKey[];

function roleOf(user: any): string {
  const role = user?.role;
  return typeof role === 'string' ? role : role?.name ?? '';
}

/** The reader kinds a user holds. An admin is also a company reader; HR (a flag) is a company reader, not an admin. */
export function readerKinds(user: any): ReaderKind[] {
  const role = roleOf(user);
  if (role === 'ADMIN' || role === 'SUPER_ADMIN') return ['ADMIN', 'COMPANY'];
  if (user?.isHR === true) return ['COMPANY'];
  if (role === 'MANAGER' || role === 'TEAM_LEAD') return ['TEAM'];
  return ['SELF'];
}

export function mayRead(user: any, dashboard: DashboardKey): boolean {
  const kinds = readerKinds(user);
  return DASHBOARDS[dashboard].readers.some((r) => kinds.includes(r));
}
