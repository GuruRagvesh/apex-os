/**
 * The one Apex definition of a signed-in person's current POSITION (what Apex calls their designation).
 *
 * Source of truth: `User.designation`. It is the value the Apex profile and the change-request flow write (`designation` is a
 * hierarchy request field), and the value Apex itself reads for the person: `/auth/me`, the "my hierarchy" summary and the
 * Settings header. The per-department `UserDepartmentMembership.designation` is only a title inside one department of the
 * organisation chart; it is empty for every Sales CRM member today and, wherever both exist, equals the person's designation.
 *
 * What it never reads: the Sales CRM membership `roleLabel` or display name, CRM functions, or the Apex role name. A person with
 * no designation has NO position (`null`): callers show their own "not set" wording and never invent one.
 */
export function resolveApexPosition(user: { designation?: string | null } | null | undefined): string | null {
  const value = typeof user?.designation === 'string' ? user.designation.trim() : '';
  return value || null;
}
