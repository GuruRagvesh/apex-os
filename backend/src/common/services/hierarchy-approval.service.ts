import { Injectable, ForbiddenException, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { formatInTimeZone, fromZonedTime } from 'date-fns-tz';
import { ROLES } from '../../shared/constants/roles';
import { COMPANY_CRON_TIMEZONE } from '../constants/company-time.constants';

/** Seniority used to decide who may approve whom. */
export const ROLE_RANK: Record<string, number> = { SUPER_ADMIN: 5, ADMIN: 4, MANAGER: 3, TEAM_LEAD: 2, EMPLOYEE: 1, INTERN: 0 };

export type ApproverTier = 'TEAM_LEAD' | 'MANAGER' | 'ADMIN';
export interface ApproverCandidate {
  id: string;
  name: string;
  tier: ApproverTier;
}

/**
 * Resolves who may approve a *self-assigned* ticket, and enforces that the
 * self-assigned worker can never approve/reject/rate their own work.
 *
 * The reporting chain mirrors ChangeRequestsService exactly (the existing,
 * production approval flow): the worker's Team Lead and Manager are looked up
 * from the free-text User.teamLeadName / User.reportingManager fields, which
 * hold an *employeeId*, resolved via User.employeeId — then escalated to
 * Admin/SuperAdmin. This service is intentionally tickets-only; it does not
 * touch or refactor ChangeRequestsService.
 *
 * Phase 1 scope: review/completion/rating control only. It does NOT implement
 * creation-time pending approval (no schema change).
 *
 * LH-2 also consumes resolveApproverChainFor/isApproverFor for the leave
 * Manager-review stage. That is deliberate reuse, not scope creep: the chain
 * IS the company's reporting hierarchy, and leave approval must not answer
 * "who reports to whom" differently from ticket approval.
 */
@Injectable()
export class HierarchyApprovalService {
  constructor(private prisma: PrismaService) {}

  /**
   * A ticket is "self-assigned" when its creator is also one of its workers —
   * the primary assignee OR any secondary assignee row. Per policy this holds
   * for every role (manager/admin self-assignment counts the same as an
   * employee's). Requires `assignees` to be loaded for the secondary-assignee
   * case; falls back to the primary assignee when it isn't.
   */
  isSelfAssigned(ticket: any): boolean {
    if (!ticket?.createdById) return false;
    if (ticket.assignedToId && ticket.assignedToId === ticket.createdById) return true;
    return Boolean(
      ticket.assignees?.some?.((a: any) => (a?.userId ?? a?.user?.id) === ticket.createdById),
    );
  }

  /** True when `actorId` is the self-assigned worker (the creator who is also an assignee). */
  isSelfWorker(actorId: string | undefined, ticket: any): boolean {
    return Boolean(actorId && ticket?.createdById === actorId && this.isSelfAssigned(ticket));
  }

  /**
   * Who approves a person's requests, in order (owner, 9 Dec 2026). Used by tickets,
   * leave, regularization, meetings and asset mails:
   *   1. their Team Lead: the lead of their team in Teams, whatever that lead's role
   *      (a Super Admin can lead a team). Left out with `skipTeamLead` (project tickets);
   *   2. their Department Head (the manager set in Departments), else a Manager of the department;
   *   3. Admins, then Super Admins (an Admin or Super Admin goes to Super Admins first).
   * Only someone above the person counts at steps 1-2 (a Team Lead's own request goes past
   * their team to the Department Head), and the person is never in the list.
   * The free-text "Team Lead" / "Reporting Manager" profile fields are not used: they hold
   * names, not IDs, so they matched nobody and everything fell to Admin.
   */
  async resolveApproverChainFor(workerId: string, opts: { skipTeamLead?: boolean } = {}): Promise<ApproverCandidate[]> {
    const worker = await this.prisma.user.findUnique({
      where: { id: workerId },
      include: { role: true },
    });
    if (!worker) return [];

    const myRank = await this.effectiveRank(worker);
    const chain: ApproverCandidate[] = [];
    const seen = new Set<string>([workerId]); // never include the worker
    const push = (u: any, tier: ApproverTier, needsSeniority: boolean) => {
      if (!u || !u.isActive || seen.has(u.id)) return;
      if (needsSeniority && (ROLE_RANK[String(u.role?.name ?? '').toUpperCase()] ?? 0) <= myRank) return;
      seen.add(u.id);
      chain.push({ id: u.id, name: u.name, tier });
    };

    if (!opts.skipTeamLead) {
      for (const lead of await this.teamLeadsOf(workerId, worker.departmentId)) push(lead, 'TEAM_LEAD', true);
    }
    if (worker.departmentId) {
      for (const head of await this.departmentHeadsOf(worker.departmentId)) push(head, 'MANAGER', true);
    }
    const order = myRank >= ROLE_RANK.ADMIN
      ? [ROLES.SUPER_ADMIN, ROLES.ADMIN]
      : [ROLES.ADMIN, ROLES.SUPER_ADMIN];
    for (const name of order) {
      const admins = await this.prisma.user.findMany({
        where: { isActive: true, role: { name } },
        include: { role: true },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      });
      for (const a of admins ?? []) push(a, 'ADMIN', false);
    }
    return chain;
  }

  /**
   * Seniority for a person's OWN requests (owner, 9 Dec 2026): someone who leads a team in
   * Teams counts as a Team Lead, whatever their account role, so their requests go to their
   * Department Head (e.g. a Super Admin who leads a team goes to that department's head).
   * Their account role still decides what they can see and approve for others.
   */
  async effectiveRank(user: any): Promise<number> {
    const rank = ROLE_RANK[String(user?.role?.name ?? '').toUpperCase()] ?? 0;
    if (rank <= ROLE_RANK.TEAM_LEAD || !user?.id) return rank;
    const leads = await this.prisma.team.count({ where: { teamLeadId: user.id, isActive: true } });
    return leads > 0 ? ROLE_RANK.TEAM_LEAD : rank;
  }

  /** The leads of the teams this person belongs to (a team in their own department first). */
  async teamLeadsOf(userId: string, departmentId?: string | null): Promise<any[]> {
    const memberships = await this.prisma.teamMember.findMany({
      where: { userId, team: { isActive: true, teamLeadId: { not: null } } },
      select: { team: { select: { departmentId: true, teamLead: { include: { role: true } } } } },
    });
    return (memberships ?? [])
      .map((m: any) => m.team)
      .filter((team: any) => team?.teamLead)
      .sort((a: any, b: any) => Number(b.departmentId === departmentId) - Number(a.departmentId === departmentId))
      .map((team: any) => team.teamLead);
  }

  /** The Department Head(s) set in Departments, else the department's Managers. */
  async departmentHeadsOf(departmentId: string): Promise<any[]> {
    const heads = await this.prisma.managerDeptAccess.findMany({
      where: { departmentId, manager: { isActive: true } },
      include: { manager: { include: { role: true } } },
      orderBy: { createdAt: 'asc' },
    });
    if (heads?.length) return heads.map((h: any) => h.manager);
    return (await this.prisma.user.findMany({
      where: { isActive: true, departmentId, role: { name: ROLES.MANAGER } },
      include: { role: true },
      orderBy: { name: 'asc' },
    })) ?? [];
  }

  /** Those among `ids` with approved leave covering today (company time). */
  async onLeaveToday(ids: string[], now = new Date()): Promise<Set<string>> {
    if (!ids.length) return new Set();
    const day = formatInTimeZone(now, COMPANY_CRON_TIMEZONE, 'yyyy-MM-dd');
    const dayStart = fromZonedTime(`${day}T00:00:00`, COMPANY_CRON_TIMEZONE);
    const dayEnd = fromZonedTime(`${day}T23:59:59.999`, COMPANY_CRON_TIMEZONE);
    const rows = await this.prisma.leaveRequest.findMany({
      where: { userId: { in: ids }, status: 'APPROVED', startDate: { lte: dayEnd }, endDate: { gte: dayStart } },
      select: { userId: true },
    });
    return new Set((rows ?? []).map((r: any) => r.userId));
  }

  /**
   * Who approves a meeting (owner, 9 Dec 2026). Everyone returned is asked; the first
   * decision counts.
   * - Anyone in the meeting ranked above the organizer (a Team Lead, Manager or Admin who
   *   was there) is asked.
   * - Everyone else in it, the organizer included, adds their own first approver from the
   *   chain above (Team Lead from Teams, Department Head, Manager, Admin, Super Admin) who
   *   is above the organizer and not on leave today.
   * So same-department employees go to their Team Lead; two departments to both Team Leads;
   * a Manager or Admin in the room is asked too; Team Leads with their Manager go to the
   * Manager. The organizer never approves their own meeting.
   */
  async resolveMeetingApprovers(organizerId: string, participantIds: string[]): Promise<ApproverCandidate[]> {
    const ids = [...new Set([organizerId, ...participantIds])];
    const people = (await this.prisma.user.findMany({ where: { id: { in: ids } }, include: { role: true } })) ?? [];
    const organizer = people.find((p: any) => p.id === organizerId);
    if (!organizer) return [];
    const rankOf = (u: any) => ROLE_RANK[String(u?.role?.name ?? '').toUpperCase()] ?? 0;
    const orgRank = await this.effectiveRank(organizer);
    const result: ApproverCandidate[] = [];
    const add = (c: ApproverCandidate) => {
      if (c.id !== organizerId && !result.some((r) => r.id === c.id)) result.push(c);
    };
    const tierOf = (rank: number): ApproverTier => (rank >= ROLE_RANK.ADMIN ? 'ADMIN' : rank >= ROLE_RANK.MANAGER ? 'MANAGER' : 'TEAM_LEAD');

    // Seniors who were in the meeting.
    for (const person of people) {
      if (person.id === organizerId || !person.isActive) continue;
      if (rankOf(person) > orgRank && rankOf(person) >= ROLE_RANK.TEAM_LEAD) add({ id: person.id, name: person.name, tier: tierOf(rankOf(person)) });
    }
    // Everyone else brings their own first approver who is above the organizer.
    for (const person of people) {
      if (person.id !== organizerId && rankOf(person) > orgRank && rankOf(person) >= ROLE_RANK.TEAM_LEAD) continue;
      const chain = await this.resolveApproverChainFor(person.id);
      if (!chain.length) continue;
      const chainUsers = (await this.prisma.user.findMany({ where: { id: { in: chain.map((c) => c.id) } }, include: { role: true } })) ?? [];
      const ranks = new Map(chainUsers.map((u: any) => [u.id, rankOf(u)]));
      const fit = chain.filter((c) => c.id !== organizerId
        && ((ranks.get(c.id) ?? 0) > orgRank || (c.tier === 'ADMIN' && (ranks.get(c.id) ?? 0) >= orgRank)));
      const away = await this.onLeaveToday(fit.map((c) => c.id));
      const pick = fit.find((c) => !away.has(c.id)) ?? fit[0];
      if (pick) add(pick);
    }
    return result;
  }

  /** May `candidateId` be picked by hand to approve this organizer's meeting? Only someone above them. */
  async canApproveMeetingOf(organizerId: string, candidateId: string): Promise<boolean> {
    if (organizerId === candidateId) return false;
    const [organizer, candidate] = await Promise.all([
      this.prisma.user.findUnique({ where: { id: organizerId }, include: { role: true } }),
      this.prisma.user.findUnique({ where: { id: candidateId }, include: { role: true } }),
    ]);
    if (!organizer || !candidate || !candidate.isActive) return false;
    const rankOf = (u: any) => ROLE_RANK[String(u?.role?.name ?? '').toUpperCase()] ?? 0;
    const c = rankOf(candidate);
    const o = await this.effectiveRank(organizer);
    // Only a Team Lead or above ever approves, and only someone above the organizer.
    return c >= ROLE_RANK.TEAM_LEAD && (c > o || (c >= ROLE_RANK.ADMIN && c >= o));
  }

  /** The primary approver to notify/route to: the first in the chain who is not on leave today. */
  async resolvePrimaryApproverFor(workerId: string, opts: { skipTeamLead?: boolean } = {}): Promise<ApproverCandidate | null> {
    const chain = await this.resolveApproverChainFor(workerId, opts);
    if (!chain.length) return null;
    const away = await this.onLeaveToday(chain.map((c) => c.id));
    return chain.find((c) => !away.has(c.id)) ?? chain[0];
  }

  /** True if `actorId` is anywhere in the worker's resolved approver chain. */
  async isApproverFor(actorId: string | undefined, workerId: string, opts: { skipTeamLead?: boolean } = {}): Promise<boolean> {
    if (!actorId) return false;
    const chain = await this.resolveApproverChainFor(workerId, opts);
    return chain.some((c) => c.id === actorId);
  }

  /**
   * Throws unless `actor` may approve/reject this self-assigned ticket. Only call
   * for self-assigned tickets. Enforces: the worker can never approve; only the
   * resolved reporting hierarchy may; clear failure when no approver exists.
   */
  async assertIsHierarchyApprover(actor: any, ticket: any): Promise<void> {
    const workerId = ticket.createdById; // self-assigned ⇒ creator is the worker
    if (actor?.id === workerId) {
      throw new ForbiddenException(
        'You cannot approve, reject, or complete your own self-assigned ticket. It must be reviewed by your reporting hierarchy.',
      );
    }
    
    if (ticket.approverId && ticket.approverId === actor?.id) {
      return; // Pre-assigned approver is always authorized.
    }

    const chain = await this.resolveApproverChainFor(workerId);
    if (chain.length === 0) {
      throw new BadRequestException(
        'No valid hierarchy approver could be found for this self-assigned ticket. Completion is blocked until another authorized approver is assigned.',
      );
    }
    if (!chain.some((c) => c.id === actor?.id)) {
      throw new ForbiddenException(
        "Only this ticket owner's reporting hierarchy can approve or send back their self-assigned work.",
      );
    }
  }

  /**
   * Resolves the active Team Lead who must approve TASK creation by an Employee/Intern.
   * Strictly TEAM_LEAD tier — never escalates to Manager/Admin/SuperAdmin, never the
   * creator themselves. Tries, in order:
   *   1. explicit hierarchy mapping (User.teamLeadName employeeId → active TL),
   *   2. structural team relation (a team the user belongs to whose lead is an active TL),
   *   3. department fallback (the sole active TEAM_LEAD in the user's department).
   * Returns the resolved TL, or null when none exists (caller fails clearly). Throws a
   * clear BadRequestException only for the genuinely ambiguous "multiple department TLs"
   * case, where a specific TL must be assigned to the user.
   */
  async resolveTaskCreationApprover(creatorId: string): Promise<ApproverCandidate | null> {
    // 1) Explicit mapping (User.teamLeadName → employeeId), via the existing chain.
    const chain = await this.resolveApproverChainFor(creatorId);
    const explicitTl = chain.find((c) => c.tier === 'TEAM_LEAD');
    if (explicitTl) return explicitTl;

    // Load the creator for the structural + department fallbacks.
    const creator = await this.prisma.user.findUnique({
      where: { id: creatorId },
      select: {
        departmentId: true,
        teamMemberships: { select: { team: { select: { teamLeadId: true } } } },
      },
    });
    if (!creator) return null;

    // 2) Structural team relation: the lead of a team the creator belongs to,
    //    if that lead is an active Team Lead and not the creator.
    const teamLeadIds = [
      ...new Set(
        (creator.teamMemberships ?? [])
          .map((m: any) => m?.team?.teamLeadId)
          .filter((id: any): id is string => !!id && id !== creatorId),
      ),
    ];
    for (const leadId of teamLeadIds) {
      const lead = await this.prisma.user.findFirst({
        where: { id: leadId, isActive: true, role: { name: ROLES.TEAM_LEAD } },
        select: { id: true, name: true },
      });
      if (lead) return { id: lead.id, name: lead.name, tier: 'TEAM_LEAD' };
    }

    // 3) Department fallback: active TEAM_LEAD(s) in the creator's department.
    if (!creator.departmentId) return null;
    const deptLeads = await this.prisma.user.findMany({
      where: {
        isActive: true,
        departmentId: creator.departmentId,
        role: { name: ROLES.TEAM_LEAD },
        id: { not: creatorId }, // never the creator themselves
      },
      select: { id: true, name: true },
    });
    if (deptLeads.length === 1) {
      return { id: deptLeads[0].id, name: deptLeads[0].name, tier: 'TEAM_LEAD' };
    }
    if (deptLeads.length > 1) {
      throw new BadRequestException(
        'Multiple active Team Leads were found. Please assign a specific Team Lead to this user.',
      );
    }
    return null; // none → caller raises the clear "no active Team Lead" error
  }
}
