import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { ROLES } from '../../shared/constants/roles';
import { AccessPolicyService } from './access-policy.service';
import { Prisma } from '@prisma/client';

/**
 * Sales CRM record scope (WP-02). The level and its department/team ids come
 * only from the entitlement snapshot SalesCrmAccessGuard put on the request;
 * nothing here reads authority from a request body. The pure builders below
 * take already-resolved user ids so every branch is unit-testable; the
 * service methods resolve team and department membership from Apex data.
 */

export type CrmScopeLevel = 'COMPANY' | 'DEPARTMENT' | 'TEAM' | 'OWN';

export interface ResolvedCrmScope {
  level: CrmScopeLevel;
  /** DEPARTMENT: the scope departments. */
  departmentIds: string[];
  /**
   * TEAM: members and team leads of the scope teams, a Team Lead's direct reports, plus the actor.
   * DEPARTMENT: users whose Apex department is a scope department, plus the actor.
   * COMPANY / OWN: the actor only.
   */
  userIds: string[];
}

export interface LeadAccessGrantRecord {
  leadId: string;
  userId: string;
  revokedAt: Date | null;
  expiresAt?: Date | null;
}

/** [start, end) of an Asia/Kolkata calendar day given as YYYY-MM-DD; null when the value is not a real date. */
export function kolkataDayRange(day: string): { gte: Date; lt: Date } | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const start = new Date(`${day}T00:00:00+05:30`);
  if (Number.isNaN(start.getTime())) return null;
  // Reject impossible dates that Date silently rolls over (2026-02-31).
  if (new Date(start.getTime() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10) !== day) return null;
  return { gte: start, lt: new Date(start.getTime() + 24 * 60 * 60 * 1000) };
}

/**
 * Leads somebody worked on inside the given days (owner, 17 Dec 2026): any activity counts, such as the lead being created, a call, a stage or
 * owner change, a follow-up or an added requirement. `value` is "from..to" or a single day, several separated by ";", inclusive
 * Asia/Kolkata days. null when a part is not a real day or is reversed.
 */
export function leadActivityDatesCondition(value: string): any | null {
  const ranges: { gte: Date; lt: Date }[] = [];
  for (const part of value.split(';')) {
    const [from, to = from] = part.split('..');
    const first = kolkataDayRange(from);
    const last = kolkataDayRange(to);
    if (!first || !last || first.gte > last.gte) return null;
    ranges.push({ gte: first.gte, lt: last.lt });
  }
  // Adding a requirement writes to the requirement's own history, not the lead's, and some older leads have no "created" entry:
  // both dates are read directly.
  return {
    OR: [
      { activities: { some: { OR: ranges.map((occurredAt) => ({ occurredAt })) } } },
      { requirements: { some: { OR: ranges.map((createdAt) => ({ createdAt })) } } },
      ...ranges.map((createdAt) => ({ createdAt })),
    ],
  };
}

/**
 * Leads that changed hands (owner, 17 Dec 2026), from the ownership history, seen from the given people: the owners chosen in the Owner
 * filter, else the caller. `transferred`: one of them owned it before and someone else owns it now. `received`: someone else owned it
 * before and one of them owns it now.
 */
export function leadTransferCondition(transfer: string, people: string[]): any {
  if (!people.length || !['transferred', 'received'].includes(transfer)) return NO_RECORDS;
  return {
    OR: people.map((id) => (transfer === 'transferred'
      ? { ownerId: { not: id }, ownershipHistory: { some: { previousOwnerId: id } } }
      : { ownerId: id, ownershipHistory: { some: { previousOwnerId: { not: id } } } })),
  };
}

/** Nothing matches: the shape every builder returns when it must fail closed. */
export const NO_RECORDS = { id: { in: [] as string[] } };

/** Follow-up statuses that end a follow-up: anything else is still incomplete. */
export const CLOSED_FOLLOWUP_STATUSES = ['Completed', 'Cancelled', 'Canceled'] as const;
/** The CRM's follow-up overdue grace (FOLLOWUP_OVERDUE_GRACE_MS in sales-crm/followups/followup-logic.ts, 5 minutes). */
const OVERDUE_GRACE_MS = 5 * 60_000;

/**
 * The ONE "lead with an overdue follow-up" rule shared by the team Dashboard's Overdue Follow-ups card and the Leads page filter it
 * opens (`overdueFollowups=1`), so the card and the list always agree. A lead counts once however many overdue follow-ups it has.
 * Overdue = still incomplete (not Completed / Cancelled, no completion time) and due before now minus the 5-minute grace.
 * Recommended-but-unconfirmed interpretation (2026-12-07): see CRM-SPLIT-INVENTORY.md.
 */
/**
 * The Lead Source choices (owner 2026-12-11): the Leads page Source filter offers exactly these plus NOT_SPECIFIED_SOURCE, and Add Lead
 * offers these except "LinkedIn Lead", which is the source of every lead added through Add LinkedIn Lead (entryType LINKEDIN).
 */
export const LEAD_SOURCE_CHOICES = ["Self Source - LinkedIn", "LinkedIn Lead", "Reference", "Incoming", "Event", "Meta Ad's", "Google Ad's", "LinkedIn Paid Ad's"] as const;
export const LINKEDIN_LEAD_SOURCE = 'LinkedIn Lead';
/** A filter choice only: every lead whose source is none of LEAD_SOURCE_CHOICES (empty, legacy or free text). Never stored by Add Lead. */
export const NOT_SPECIFIED_SOURCE = 'Not specified';

/** A stored source holds this choice: the whole value, or one part of a comma separated list ("Reference, Event"), any letter case. */
function sourcePartCondition(source: string): Prisma.LeadWhereInput {
  const mode = Prisma.QueryMode.insensitive;
  return {
    OR: [
      { leadSource: { equals: source, mode } },
      { leadSource: { startsWith: `${source},`, mode } },
      { leadSource: { endsWith: `, ${source}`, mode } },
      { leadSource: { contains: `, ${source},`, mode } },
    ],
  };
}

/**
 * The Leads page Source multi-select (2026-12-11). A listed choice matches a lead whose source holds it; "LinkedIn Lead" also matches
 * every lead added through Add LinkedIn Lead; "Not specified" matches every other lead (no source, or none of the listed choices).
 * Anything else is matched exactly, as before.
 */
export function leadSourcesCondition(selected: readonly string[]): Prisma.LeadWhereInput {
  const known = new Map(LEAD_SOURCE_CHOICES.map((choice) => [choice.toLocaleLowerCase('en-US'), choice]));
  const parts: Prisma.LeadWhereInput[] = [];
  const exact: string[] = [];
  for (const raw of selected) {
    const value = String(raw).trim();
    const key = value.toLocaleLowerCase('en-US');
    if (key === NOT_SPECIFIED_SOURCE.toLocaleLowerCase('en-US')) {
      parts.push({
        AND: [
          { NOT: { entryType: 'LINKEDIN' } },
          { OR: [{ leadSource: null }, { AND: LEAD_SOURCE_CHOICES.map((choice) => ({ NOT: sourcePartCondition(choice) })) }] },
        ],
      });
    } else if (known.has(key)) {
      const choice = known.get(key)!;
      parts.push(choice === LINKEDIN_LEAD_SOURCE ? { OR: [sourcePartCondition(choice), { entryType: 'LINKEDIN' }] } : sourcePartCondition(choice));
    } else if (value) {
      exact.push(value);
    }
  }
  if (exact.length) parts.push({ leadSource: { in: exact } });
  return parts.length ? { OR: parts } : {};
}

export function overdueFollowupLeadCondition(now: Date) {
  return {
    followups: {
      some: {
        status: { notIn: [...CLOSED_FOLLOWUP_STATUSES] },
        completedAt: null,
        dueAt: { lt: new Date(now.getTime() - OVERDUE_GRACE_MS) },
      },
    },
  };
}

/** Former-owner grants still in force for this user (source LeadAccessGrant: revokedAt null). */
export function activeGrantLeadIds(grants: LeadAccessGrantRecord[], userId: string, now: Date): string[] {
  return [...new Set(grants
    .filter((g) => g.userId === userId && !g.revokedAt && (!g.expiresAt || g.expiresAt.getTime() > now.getTime()))
    .map((g) => g.leadId))];
}

function or(clauses: any[]): any {
  const parts = clauses.filter((c) => c && Object.keys(c).length > 0);
  if (parts.length === 0) return NO_RECORDS;
  return parts.length === 1 ? parts[0] : { OR: parts };
}

/**
 * Lead scope. COMPANY: everything; DEPARTMENT: own or a scope department;
 * TEAM: owner is a scope-team member or its team lead; OWN: own. A live
 * former-owner grant adds that lead at every level below COMPANY.
 */
export function leadScopeWhere(userId: string, scope: ResolvedCrmScope, grantedLeadIds: string[] = []): any {
  if (scope.level === 'COMPANY') return {};
  const granted = grantedLeadIds.length ? [{ id: { in: grantedLeadIds } }] : [];
  if (scope.level === 'DEPARTMENT' && scope.departmentIds.length) {
    return or([{ ownerId: userId }, { departmentId: { in: scope.departmentIds } }, ...granted]);
  }
  if (scope.level === 'TEAM' && scope.userIds.length) {
    return or([{ ownerId: { in: [...new Set([userId, ...scope.userIds])] } }, ...granted]);
  }
  return or([{ ownerId: userId }, ...granted]);
}

/** Activities, follow-ups, notes and deals inherit the parent lead's scope. */
export function leadChildScopeWhere(userId: string, scope: ResolvedCrmScope, grantedLeadIds: string[] = []): any {
  const lead = leadScopeWhere(userId, scope, grantedLeadIds);
  return Object.keys(lead).length ? { lead } : {};
}

/**
 * The actor columns a requirement is scoped over (source PipelineAccessService:
 * owner, creator, sourcing lead, and the linked lead's owner). createdById and
 * sourcingLeadId arrive on the Apex Requirement model in WP-06; callers pass
 * the columns that exist until then.
 */
export const REQUIREMENT_ACTOR_FIELDS = ['ownerId', 'createdById', 'sourcingLeadId'] as const;

export function requirementScopeWhere(userId: string, scope: ResolvedCrmScope, fields: readonly string[] = REQUIREMENT_ACTOR_FIELDS): any {
  if (scope.level === 'COMPANY') return {};
  const ids = scope.level === 'OWN' ? [userId] : [...new Set([userId, ...scope.userIds])];
  const match = ids.length === 1 ? ids[0] : { in: ids };
  const clauses: any[] = fields.map((f) => ({ [f]: match }));
  clauses.push({ lead: { ownerId: match } });
  if (scope.level === 'DEPARTMENT' && scope.departmentIds.length) clauses.push({ lead: { departmentId: { in: scope.departmentIds } } });
  return or(clauses);
}

/**
 * Master data (clients, contacts, trainers, vendors, service lines): anyone
 * holding the view action reads company-wide (source DatabaseService). A
 * change needs COMPANY scope, ownership, or the owner inside the actor's
 * DEPARTMENT or TEAM scope (source assertCanMutate). Ownerless records are
 * changeable only with COMPANY scope.
 */
export function canMutateMasterRecord(userId: string, scope: ResolvedCrmScope, owner: { id: string; departmentId: string | null } | null): boolean {
  if (scope.level === 'COMPANY') return true;
  if (!owner) return false;
  if (owner.id === userId) return true;
  if (scope.level === 'DEPARTMENT') return Boolean(owner.departmentId && scope.departmentIds.includes(owner.departmentId));
  if (scope.level === 'TEAM') return scope.userIds.includes(owner.id);
  return false;
}

/**
 * The source's role-based audit ladder (audit.view.*): Admin/Super Admin COMPANY, Manager DEPARTMENT, Team Lead TEAM,
 * everyone else OWN. Kept as a reference for parity tests only: since WP-18 (D7) audit scope comes from the entitlement
 * scope (see SalesAccessService.resolveAuditScope), never from a role name.
 */
export function auditScopeLevel(roleName: string): CrmScopeLevel {
  if (roleName === ROLES.SUPER_ADMIN || roleName === ROLES.ADMIN) return 'COMPANY';
  if (roleName === ROLES.MANAGER) return 'DEPARTMENT';
  if (roleName === ROLES.TEAM_LEAD) return 'TEAM';
  return 'OWN';
}

export function auditScopeWhere(userId: string, scope: ResolvedCrmScope, actorField = 'userId'): any {
  if (scope.level === 'COMPANY') return {};
  const ids = scope.level === 'OWN' ? [userId] : [...new Set([userId, ...scope.userIds])];
  return { [actorField]: ids.length === 1 ? ids[0] : { in: ids } };
}

/** Notifications are only ever the target user's own. */
export function notificationScopeWhere(userId: string, targetField = 'targetUserId'): any {
  return { [targetField]: userId };
}

/**
 * Reporting hierarchy (user decision 2026-12-09): in dashboards, Analytics and Reports a person sees their own work and that of people in a
 * more junior role (higher Role.level), never a peer or a senior. Super Admin (level 0) therefore sees everyone; an Admin sees Managers,
 * Team Leads and Employees but not the Super Admin; two Managers never see each other; a Team Lead never sees their Manager.
 * Without a known role level only the caller's own work is shown (fail closed).
 */
export function reportingRoleLevel(user: any): number | null {
  const level = user?.role?.level;
  return typeof level === 'number' && Number.isFinite(level) ? level : null;
}

export function reportingPeopleWhere(user: any): Prisma.UserWhereInput | null {
  const level = reportingRoleLevel(user);
  if (level === null || !user?.id) return null;
  return { OR: [{ id: user.id }, { role: { level: { gt: level } } }] };
}

export function reportingLeadWhere(user: any): Prisma.LeadWhereInput | null {
  const level = reportingRoleLevel(user);
  if (level === null || !user?.id) return null;
  return { OR: [{ ownerId: user.id }, { ownerId: null }, { owner: { role: { level: { gt: level } } } }] };
}

/** A lead scope narrowed by the reporting hierarchy. A "no records" scope and a caller without a role level are returned unchanged. */
export function narrowToReporting<T = any>(scope: T, user: any, peerTeamUserIds: readonly string[] = []): T {
  const clause = reportingLeadWhere(user);
  const anyScope = scope as any;
  if (!clause || (Array.isArray(anyScope?.id?.in) && anyScope.id.in.length === 0)) return scope;
  const parts = [...(anyScope && Object.keys(anyScope).length ? [anyScope] : []), clause, ...(peerTeamUserIds.length ? [{ OR: [{ ownerId: null }, { ownerId: { notIn: [...peerTeamUserIds] } }] }] : [])];
  return (parts.length === 1 ? parts[0] : { AND: parts }) as T;
}

export interface ReportingPerson { id: string; name: string | null; reportingManager: string | null; level: number | null; /** The department of the person's active Sales CRM membership. */ crmDepartmentId?: string | null }

/**
 * People who belong to a peer's team (owner 2026-12-09): walking a person's reporting line (User.reportingManager, matched by name), the
 * first person at the caller's level or above decides. The caller: theirs. A peer at the same level (another Manager): that peer's,
 * so the caller never sees them. Someone more senior (the Admin both Managers report to) or no reporting line: not a peer's team.
 * Example: Ajay reports to Krunal, so Tejas (also a Manager) does not see Ajay; Krunal does.
 * The CRM department comes first (owner 2026-12-19): the members of the caller's own Sales CRM department are the caller's team even when
 * their HR profile names another Manager, unless a second Manager shares that department.
 * Applies to Managers only: a Team Lead's people are set by their CRM access (owner: Sumedh sees Mitali, Vaishnavi, Harshal and Sushant,
 * whose recorded managers differ), and the Admin and Super Admin see everyone below them.
 */
export const PEER_TEAM_LEVEL = 2;
export function peerTeamMembers(viewer: { id: string; level: number | null }, people: readonly ReportingPerson[]): string[] {
  if (viewer.level !== PEER_TEAM_LEVEL) return [];
  const byName = new Map<string, ReportingPerson | null>();
  for (const person of people) {
    const key = (person.name ?? '').trim().toLowerCase().replace(/s+/g, ' ');
    if (key) byName.set(key, byName.has(key) ? null : person); // two people with one name: the line is ambiguous, so it is not followed
  }
  const managerOf = (person: ReportingPerson) => byName.get((person.reportingManager ?? '').trim().toLowerCase().replace(/s+/g, ' ')) ?? null;
  const department = people.find((person) => person.id === viewer.id)?.crmDepartmentId ?? null;
  const ownDepartment = department !== null && !people.some((person) => person.id !== viewer.id && person.level === viewer.level && person.crmDepartmentId === department) ? department : null;
  const out: string[] = [];
  for (const person of people) {
    if (person.id === viewer.id) continue;
    if (ownDepartment !== null && person.crmDepartmentId === ownDepartment) continue;
    const seen = new Set<string>([person.id]);
    for (let manager = managerOf(person); manager && !seen.has(manager.id); manager = managerOf(manager)) {
      seen.add(manager.id);
      if (manager.id === viewer.id) break;
      if (manager.level !== null && manager.level <= viewer.level) {
        if (manager.level === viewer.level) out.push(person.id);
        break;
      }
    }
  }
  return out;
}

/** Loads the directory and returns the ids of people in a peer's team for this caller (see peerTeamMembers). */
export async function peerTeamUserIds(prisma: any, user: any): Promise<string[]> {
  const level = reportingRoleLevel(user);
  if (level !== PEER_TEAM_LEVEL || !user?.id || typeof prisma?.user?.findMany !== 'function') return [];
  const rows = await prisma.user.findMany({ where: { isActive: true }, select: { id: true, name: true, reportingManager: true, role: { select: { level: true } }, salesCrmMember: { select: { state: true, departmentId: true } } } });
  if (!Array.isArray(rows)) return [];
  return peerTeamMembers({ id: user.id, level }, rows.map((row: any) => ({ id: row.id, name: row.name ?? null, reportingManager: row.reportingManager ?? null, level: typeof row.role?.level === 'number' ? row.role.level : null, crmDepartmentId: row.salesCrmMember?.state === 'ACTIVE' ? row.salesCrmMember.departmentId ?? null : null })));
}

@Injectable()
export class SalesAccessService {
  constructor(
    private prisma: PrismaService,
    private access: AccessPolicyService,
  ) {}

  /**
   * SHARED LEAD DIRECTORY (read only). Every ACTIVE Sales CRM member holding `leads.view` sees every active, non-archived lead,
   * whatever the owner and whatever their OWN / TEAM / DEPARTMENT scope. Only the ordinary filters and the contact-search
   * protection (see buildFilterWhere) apply. It fails closed without a valid entitlement from the guard that holds `leads.view`.
   *
   * It must feed ONLY the Leads-page list and the shared detail. Every change and every child resource keeps the scope-aware
   * `buildLeadWhereForUser` / `findAccessibleLead` below, and response mappers still redact contact, money and sensitive text.
   */
  async buildLeadReadWhereForUser(filters: any = {}, user?: any): Promise<any> {
    const entitlement = this.entitlementFor(user);
    if (!entitlement || !(entitlement.actions ?? []).includes('leads.view')) return NO_RECORDS;
    // Team Dashboard drill-through: the same operational scope the Dashboard counts in (no former-owner grants).
    if (filters.inScope) return this.andWhere(this.buildFilterWhere(filters, user), await this.buildScope(user, false), { deletedAt: null });
    return this.andWhere(this.buildFilterWhere(filters, user), { deletedAt: null });
  }

  /** A lead in the shared directory (read only). Missing, archived or no `leads.view` entitlement answers 404. */
  async findDirectoryLead(id: string, user: any, include?: any): Promise<any> {
    const where = await this.buildLeadReadWhereForUser({}, user);
    const allowed = await this.prisma.lead.count({ where: this.andWhere({ id }, where) });
    if (!allowed) throw new NotFoundException('Lead not found');
    return this.prisma.lead.findUnique({ where: { id }, include });
  }

  /**
   * Of these lead ids, the ones inside the caller's operational (mutation) scope: `record` includes former-owner grants,
   * `write` does not. Used to mark shared rows the caller can read but not work.
   */
  async leadScopeFlags(ids: string[], user: any): Promise<{ record: Set<string>; write: Set<string> }> {
    if (!ids.length) return { record: new Set(), write: new Set() };
    const [record, write] = await Promise.all([
      this.buildLeadWhereForUser({}, user),
      this.buildLeadWhereForUser({}, user, { includeGrants: false }),
    ]);
    const [r, w] = await Promise.all([
      this.prisma.lead.findMany({ where: this.andWhere({ id: { in: ids } }, record), select: { id: true } }),
      this.prisma.lead.findMany({ where: this.andWhere({ id: { in: ids } }, write), select: { id: true } }),
    ]);
    return { record: new Set(r.map((x: any) => x.id)), write: new Set(w.map((x: any) => x.id)) };
  }

  /**
   * MUTATION / OPERATIONAL scope (every write path, child resource, deal, requirement, dashboard and analytics caller).
   * Leads the caller may reach: filters AND record scope AND not archived.
   * `includeGrants: false` drops live former-owner grants, which give
   * read-only access (used by every write path).
   */
  async buildLeadWhereForUser(filters: any = {}, user?: any, options: { includeGrants?: boolean; archived?: boolean; db?: Prisma.TransactionClient } = {}): Promise<any> {
    const filterWhere = this.buildFilterWhere(filters, user);
    const scopeWhere = await this.buildScope(user, options.includeGrants !== false, options.db);
    // `archived` is only for the administrator's read-only Archived Leads list; every other caller keeps the active-only rule.
    return this.andWhere(filterWhere, scopeWhere, options.archived ? { deletedAt: { not: null } } : { deletedAt: null });
  }

  /**
   * A lead the caller may see. Out of scope reads answer 404 (the record's
   * existence is not revealed); writes answer 403 so the caller knows it is a
   * permission problem.
   */
  async findAccessibleLead(id: string, user: any, include?: any, intent: 'read' | 'write' = 'write'): Promise<any> {
    const existing = await this.prisma.lead.findUnique({ where: { id }, select: { id: true, deletedAt: true } });
    // Archived leads are gone for everyone (read and write alike).
    if (!existing || existing.deletedAt) throw new NotFoundException('Lead not found');
    const where = await this.buildLeadWhereForUser({}, user);
    const allowed = await this.prisma.lead.count({ where: this.andWhere({ id }, where) });
    if (!allowed) {
      if (intent === 'read') throw new NotFoundException('Lead not found');
      throw new ForbiddenException('You do not have permission to change this lead');
    }
    if (intent === 'write') {
      // A former owner reaches the lead only through a grant, which is read-only.
      const withoutGrants = await this.buildLeadWhereForUser({}, user, { includeGrants: false });
      const writable = await this.prisma.lead.count({ where: this.andWhere({ id }, withoutGrants) });
      if (!writable) throw new ForbiddenException('Former-owner access is read-only');
    }
    return this.prisma.lead.findUnique({ where: { id }, include });
  }

  async assertCanEditLead(user: any, lead: any): Promise<void> {
    if (this.access.isAdmin(user)) return;
    if (lead.ownerId === user?.id) return;
    throw new ForbiddenException('You do not have permission to edit this lead');
  }

  // Manager is bulk-manage; Team Lead is deliberately excluded here — matches
  // the frontend's existing canBulkManage, which never granted TEAM_LEAD this tier.
  async assertCanBulkManageLeads(user: any): Promise<void> {
    const roleName = this.access.roleName(user);
    if ([ROLES.SUPER_ADMIN, ROLES.ADMIN, ROLES.MANAGER].includes(roleName as any)) return;
    throw new ForbiddenException('You do not have permission to perform bulk actions on leads');
  }

  async assertCanChangeLeadOwner(user: any, lead: any): Promise<void> {
    if (this.access.isAdmin(user)) return;
    const roleName = this.access.roleName(user);
    if (roleName === ROLES.MANAGER && (await this.isLeadInUserScope(user, lead))) return;
    if (lead.ownerId === user?.id) return;
    throw new ForbiddenException('You do not have permission to reassign this lead');
  }

  async assertCanDeleteLead(user: any): Promise<void> {
    if (!this.access.isAdmin(user)) {
      throw new ForbiddenException('Only admins can delete leads');
    }
  }

  /** Requirement `where` for the caller; fails closed without a valid entitlement. */
  async buildRequirementWhere(user: any, fields: readonly string[] = REQUIREMENT_ACTOR_FIELDS): Promise<any> {
    const resolved = await this.resolveScope(user);
    if (!resolved) return NO_RECORDS;
    return requirementScopeWhere(user.id, resolved, fields);
  }

  /** 403 unless the caller may change a master-data record with this owner. */
  async buildMasterMutationCheck(user: any, record: { ownerId?: string | null }): Promise<void> {
    const resolved = await this.resolveScope(user);
    const owner = record.ownerId
      ? await this.prisma.user.findUnique({ where: { id: record.ownerId }, select: { id: true, departmentId: true } })
      : null;
    if (!resolved || !canMutateMasterRecord(user.id, resolved, owner)) {
      throw new ForbiddenException('This record is outside your Sales CRM scope');
    }
  }

  /**
   * Audit `where` for the caller; requires crm.audit.view. Since WP-18 (D7) the level comes from the evaluated entitlement
   * scope, so a scope override applies and no role name is consulted.
   */
  async buildAuditWhere(user: any, actorField = 'userId'): Promise<any> {
    const resolved = await this.resolveAuditScope(user);
    return resolved ? auditScopeWhere(user.id, resolved, actorField) : NO_RECORDS;
  }

  /** The caller's audit scope (level and the people it covers), or null without a valid entitlement holding crm.audit.view. */
  async resolveAuditScope(user: any): Promise<ResolvedCrmScope | null> {
    const entitlement = this.entitlementFor(user);
    if (!entitlement || !entitlement.actions?.includes('crm.audit.view')) return null;
    return this.resolveScope(user, true);
  }

  private buildFilterWhere(filters: any, user?: any): any {
    const where: any = {};
    if (filters.search) {
      const term = String(filters.search);
      const contains = { contains: term, mode: 'insensitive' };
      // Contact fields are searchable only where the caller may see them (Admin,
      // an explicit leads.contact.view grant, their own leads or their team's), so search
      // cannot be used to probe hidden emails or phone numbers.
      const entitlement = user?.salesCrmEntitlement;
      const canSearchAllContacts = this.access.isAdmin(user) || Boolean(entitlement?.actions?.includes('leads.contact.view'));
      // A Team Lead's own team (owner, 23 Dec 2026), as LeadAccessPolicy.isTeamLeadOf shows it.
      const teamIds: string[] = entitlement?.scope?.leadTeamUserIds ?? [];
      const contactFields = [{ email: contains }, { phone: contains }, { alternatePhone: contains }];
      where.OR = [
        { company: contains },
        { poc: contains },
        { location: contains },
        ...(canSearchAllContacts ? contactFields : user?.id ? contactFields.map((field) => ({ AND: [{ ownerId: teamIds.length ? { in: [user.id, ...teamIds] } : user.id }, field] })) : []),
      ];
    }
    if (filters.scope === 'personal' && user?.id) where.ownerId = user.id;
    if (filters.overdueOnly && user?.id) {
      where.ownerId = user.id;
      where.followups = { some: { status: 'Pending', dueAt: { lte: new Date(Date.now() - 5 * 60_000) } } };
    }
    // Team Dashboard "Overdue Follow-ups" drill-through: the card's own predicate, any owner (scope comes from `inScope`).
    if (filters.overdueFollowups && !filters.overdueOnly) Object.assign(where, overdueFollowupLeadCondition(new Date()));
    if (filters.leadStage) where.leadStage = filters.leadStage;
    // A funnel group (several exact stages); ignored when a single stage is also chosen.
    if (!filters.leadStage && Array.isArray(filters.leadStages) && filters.leadStages.length) where.leadStage = { in: filters.leadStages };
    // One lead (the "needs attention" alert link).
    if (filters.leadId) where.id = filters.leadId;
    if (filters.leadSource) where.leadSource = filters.leadSource;
    if (filters.priority) where.priority = filters.priority;
    // With "transferred" the chosen owner is who handed the lead over, not who owns it now (leadTransferCondition below).
    const byFormerOwner = filters.transfer === 'transferred';
    if (filters.ownerId && !byFormerOwner) where.ownerId = filters.ownerId;
    if (filters.departmentId) where.departmentId = filters.departmentId;
    // The Leads page multi-selects (2026-12-09): several owners and several exact sources, ANDed with everything above.
    const extra: any[] = [];
    if (Array.isArray(filters.ownerIds) && filters.ownerIds.length && !byFormerOwner) extra.push({ ownerId: { in: filters.ownerIds } });
    // Sources follow the fixed Lead Source list and its "Not specified" choice (2026-12-11), see leadSourcesCondition.
    if (Array.isArray(filters.leadSources) && filters.leadSources.length) extra.push(leadSourcesCondition(filters.leadSources));
    // The Leads page date filter: leads with any activity on the chosen days.
    if (filters.activityDates) extra.push(leadActivityDatesCondition(String(filters.activityDates)) ?? NO_RECORDS);
    if (filters.transfer) {
      const chosen: string[] = filters.ownerId ? [filters.ownerId] : Array.isArray(filters.ownerIds) ? filters.ownerIds : [];
      // An administrator with "All Owners" sees every lead that went from one person to another; everyone else starts with their own.
      if (!chosen.length && this.access.isAdmin(user)) {
        extra.push({ ownershipHistory: { some: { NOT: { previousOwnerId: { equals: this.prisma.salesCrmLeadOwnershipHistory.fields.newOwnerId } } } } });
      } else extra.push(leadTransferCondition(String(filters.transfer), chosen.length ? chosen : user?.id ? [user.id] : []));
    }
    if (extra.length) where.AND = extra;
    // Created on one Asia/Kolkata calendar day (the workspace time zone).
    if (filters.createdOn) {
      const day = kolkataDayRange(String(filters.createdOn));
      if (day) where.createdAt = day;
      else where.id = { in: [] }; // not a real calendar day: nothing matches
    } else if (filters.createdFrom || filters.createdTo) {
      // Inclusive local days [createdFrom, createdTo] in Asia/Kolkata: from the start of createdFrom to the start of the day after createdTo.
      const first = kolkataDayRange(String(filters.createdFrom ?? filters.createdTo));
      const last = kolkataDayRange(String(filters.createdTo ?? filters.createdFrom));
      if (first && last && first.gte <= last.gte) where.createdAt = { gte: first.gte, lt: last.lt };
      else where.id = { in: [] }; // not real days, or reversed: nothing matches
    } else if (filters.dateFrom || filters.dateTo) {
      where.createdAt = {};
      if (filters.dateFrom) where.createdAt.gte = new Date(filters.dateFrom);
      if (filters.dateTo) where.createdAt.lte = new Date(filters.dateTo);
    }
    return where;
  }

  /**
   * Record scope comes only from the Sales CRM entitlement snapshot that
   * SalesCrmAccessGuard evaluated for this request (SalesCrmAuthorizationService).
   * No snapshot means the call did not pass the guard: fail closed.
   */
  private async buildScope(user?: any, includeGrants = true, db: Prisma.TransactionClient | PrismaService = this.prisma): Promise<any> {
    // Leads carry their owner department, so DEPARTMENT scope needs no member lookup.
    const resolved = await this.resolveScope(user, false, db);
    if (!resolved) return NO_RECORDS;
    if (resolved.level === 'COMPANY') return {};
    return leadScopeWhere(user.id, resolved, includeGrants ? await this.activeLeadGrantIds(user.id, db) : []);
  }

  /**
   * Leads shared with this user through a live former-owner grant
   * (SalesCrmLeadAccessGrant, WP-05). The grant gives read access at every
   * scope level below COMPANY; write paths ignore it.
   */
  protected async activeLeadGrantIds(userId: string, db: Prisma.TransactionClient | PrismaService = this.prisma): Promise<string[]> {
    const grants = await db.salesCrmLeadAccessGrant.findMany({
      where: { userId, revokedAt: null },
      select: { leadId: true, userId: true, revokedAt: true },
    });
    return activeGrantLeadIds(
      grants.map((grant) => ({ leadId: grant.leadId, userId: grant.userId as string, revokedAt: grant.revokedAt })),
      userId,
      new Date(),
    );
  }

  /**
   * The caller's effective record scope from the evaluated entitlement, with the people it covers (null when the call did not pass
   * the Sales CRM guard). Read-only views, such as Analytics, use it to decide which people's work they may total.
   */
  async resolveEffectiveScope(user: any): Promise<ResolvedCrmScope | null> {
    return this.resolveScope(user, true);
  }

  private entitlementFor(user: any): any | null {
    const entitlement = user?.salesCrmEntitlement;
    if (!user?.id || !entitlement?.hasWorkspaceAccess || entitlement.userId !== user.id) return null;
    return entitlement;
  }

  private async resolveScope(user: any, departmentUsers = true, db: Prisma.TransactionClient | PrismaService = this.prisma): Promise<ResolvedCrmScope | null> {
    const entitlement = this.entitlementFor(user);
    if (!entitlement) return null;
    const scope = entitlement.scope ?? { level: 'OWN', departmentIds: [], teamIds: [] };
    return this.resolveIds(user.id, { level: scope.level, departmentIds: scope.departmentIds ?? [], teamIds: scope.teamIds ?? [], reportUserIds: scope.reportUserIds ?? [] }, departmentUsers, db);
  }

  private async resolveIds(userId: string, scope: { level: CrmScopeLevel; departmentIds: string[]; teamIds: string[]; reportUserIds?: string[] }, departmentUsers = true, db: Prisma.TransactionClient | PrismaService = this.prisma): Promise<ResolvedCrmScope> {
    const reports = scope.reportUserIds ?? [];
    if (scope.level === 'TEAM' && (scope.teamIds.length || reports.length)) {
      const [members, teams] = await Promise.all([
        db.teamMember.findMany({ where: { teamId: { in: scope.teamIds }, team: { isActive: true } }, select: { userId: true } }),
        db.team.findMany({ where: { id: { in: scope.teamIds }, isActive: true }, select: { teamLeadId: true } }),
      ]);
      const ids = await this.activeMembersOnly(userId, [userId, ...reports, ...members.map((m) => m.userId), ...(teams.map((t) => t.teamLeadId).filter(Boolean) as string[])], db);
      return { level: 'TEAM', departmentIds: [], userIds: ids };
    }
    if (scope.level === 'DEPARTMENT' && scope.departmentIds.length) {
      if (!departmentUsers) return { level: 'DEPARTMENT', departmentIds: scope.departmentIds, userIds: [userId] };
      // Members only. A member's CRM department (when set) decides where they sit for CRM scope; otherwise their Apex department does.
      const inDept = { in: scope.departmentIds };
      const users = await db.user.findMany({
        where: { salesCrmMember: { is: { state: 'ACTIVE', OR: [{ departmentId: inDept }, { departmentId: null, user: { departmentId: inDept } }] } } },
        select: { id: true },
      });
      return { level: 'DEPARTMENT', departmentIds: scope.departmentIds, userIds: [...new Set([userId, ...users.map((u) => u.id)])] };
    }
    if (scope.level === 'COMPANY') return { level: 'COMPANY', departmentIds: [], userIds: [userId] };
    // TEAM or DEPARTMENT with no ids, and OWN: own records only.
    return { level: 'OWN', departmentIds: [], userIds: [userId] };
  }

  /** Keeps the caller (already entitled, so already a member) and every other ACTIVE CRM member in the list. */
  private async activeMembersOnly(callerId: string, ids: string[], db: Prisma.TransactionClient | PrismaService = this.prisma): Promise<string[]> {
    const unique = [...new Set(ids)];
    const rows = await db.user.findMany({ where: { id: { in: unique }, salesCrmMember: { is: { state: 'ACTIVE' } } }, select: { id: true } });
    const active = new Set(rows.map((row) => row.id));
    return unique.filter((id) => id === callerId || active.has(id));
  }

  private async isLeadInUserScope(user: any, lead: any): Promise<boolean> {
    if (this.access.isAdmin(user)) return true;
    const where = await this.buildLeadWhereForUser({}, user);
    const count = await this.prisma.lead.count({ where: this.andWhere({ id: lead.id }, where) });
    return count > 0;
  }

  private andWhere(...clauses: any[]): any {
    const parts = clauses.filter((clause) => clause && Object.keys(clause).length > 0);
    if (parts.length === 0) return {};
    if (parts.length === 1) return parts[0];
    return { AND: parts };
  }
}
