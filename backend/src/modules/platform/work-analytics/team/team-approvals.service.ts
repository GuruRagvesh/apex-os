import { Injectable } from '@nestjs/common';
import { formatInTimeZone } from 'date-fns-tz';
import { PrismaService } from '../../../../prisma/prisma.service';
import { TVAService } from '../../../../common/services/tva.service';
import { TicketsService } from '../../../operations/tickets/tickets.service';
import { LeaveService } from '../../../operations/leave/leave.service';
import { AssetTicketsService } from '../../../operations/assets/asset-tickets.service';
import { CorrectionDecisionService } from '../../../platform/attendance/regularization/correction-decision.service';
import { APPROVAL_KINDS, type ApprovalKind, type TeamApprovalRow, type TeamApprovalsData } from './team-approvals.types';

/** Rows listed per kind; the counts are always the full number. The largest page the owning screens ask for. */
export const ROWS_PER_KIND = 200;
const DAY_MS = 86_400_000;

type Iso = Date | string | null | undefined;
const iso = (d: Iso) => (d ? new Date(d).toISOString() : null);

/**
 * Analytics -> Team -> Approvals and the "Waiting for me" cards. Everything the
 * viewer can decide right now, read through the public method each owning
 * screen already uses, for the same person; Team works out nothing itself:
 *
 *  - ticket reviews:   TicketsService.findAll({ filter: 'actionable-review' })   (Tickets, "Needs your review")
 *  - ticket sign-offs: TicketsService.getPendingApprovals(viewer)               (GET /tickets/pending-approvals)
 *  - leave requests:   LeaveService.findAll({ status: PENDING, actionable })     (Leave, "Needs action")
 *  - corrections:      CorrectionDecisionService.queue(viewer, team | company)   (Attendance reviews)
 *  - asset requests:   AssetTicketsService.managerPending(viewer)               (My assets, "Waiting for you")
 *
 * Each count is the total that method gives, so it equals the rows the owning
 * screen lists. The only things Team reads itself are labels (the person's
 * department) and, for routed leave, the stored time the request reached its
 * current approver (its routing snapshot), so "Waiting" counts from that step.
 */
@Injectable()
export class TeamApprovalsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tva: TVAService,
    private readonly tickets: TicketsService,
    private readonly leave: LeaveService,
    private readonly corrections: CorrectionDecisionService,
    private readonly assets: AssetTicketsService,
  ) {}

  async approvals(viewer: any): Promise<TeamApprovalsData> {
    const viewerId: string = viewer?.id ?? viewer?.sub;
    const correctionsOn = await this.corrections.enabled();
    const [reviews, signoffs, leave, corrections, assets] = await Promise.all([
      this.tickets.findAll({ filter: 'actionable-review', page: 1, limit: ROWS_PER_KIND }, viewer),
      this.tickets.getPendingApprovals(viewerId),
      this.leave.findAll({ status: 'PENDING' as any, actionable: 'true', page: 1, limit: ROWS_PER_KIND }, viewer),
      correctionsOn ? this.correctionQueue(viewerId) : Promise.resolve(null),
      this.assets.managerPending(viewer),
    ]);

    const leaveSince = await this.leaveSteps(leave.items);
    const rows: TeamApprovalRow[] = [
      ...(reviews.tickets as any[]).map((t) => this.ticketRow('review', t, t.reviewStartedAt, t.approverId === viewerId ? null : 'reviewers', t.assignedTo)),
      ...(signoffs as any[]).slice(0, ROWS_PER_KIND).map((t) => this.ticketRow('signoff', t, t.approvalRequestedAt, null, t.createdBy)),
      ...(leave.items as any[]).map((l) => this.leaveRow(l, leaveSince.get(l.id) ?? null)),
      ...((corrections?.items ?? []) as any[]).map((c) => this.correctionRow(c)),
      ...(assets as any[]).map((a) => this.assetRow(a)),
    ];
    await this.addDepartments(rows);

    const counts = {
      review: reviews.total,
      signoff: (signoffs as any[]).length,
      leave: leave.total,
      correction: corrections ? corrections.total : null,
      asset: (assets as any[]).length,
    } satisfies Record<ApprovalKind, number | null>;
    return {
      view: 'approvals',
      counts,
      off: APPROVAL_KINDS.filter((k) => counts[k] === null),
      rows: rows.sort((a, b) => (b.waitingDays ?? -1) - (a.waitingDays ?? -1) || (a.since ?? '').localeCompare(b.since ?? '') || a.kind.localeCompare(b.kind) || a.id.localeCompare(b.id)),
    };
  }

  /** HR, Admin and Super Admin decide the company queue; leads their team's (the screen's own split). */
  private async correctionQueue(viewerId: string) {
    const { canViewCompany } = await this.corrections.counts(viewerId);
    return this.corrections.queue(viewerId, canViewCompany ? 'company' : 'team', 1, ROWS_PER_KIND);
  }

  /**
   * When each routed leave request reached the step it is waiting at: at the HR
   * step, the Manager's approval; otherwise its current routing snapshot (made
   * when it reached its approver, or a reroute did). Unrouted: the request date.
   */
  private async leaveSteps(items: any[]): Promise<Map<string, Iso>> {
    const ids = [...new Set(items.map((l) => l.routingSnapshotId).filter(Boolean))] as string[];
    const snaps = ids.length
      ? await (this.prisma as any).routingSnapshot.findMany({ where: { id: { in: ids } }, select: { id: true, createdAt: true } })
      : [];
    const at = new Map<string, Date>(snaps.map((s: any) => [s.id, s.createdAt]));
    return new Map(
      items.map((l) => [
        l.id,
        l.approvalStage === 'HR_REVIEW' && l.managerApprovedAt ? l.managerApprovedAt : (l.routingSnapshotId && at.get(l.routingSnapshotId)) || l.createdAt || null,
      ]),
    );
  }

  private waiting(since: Iso): Pick<TeamApprovalRow, 'since' | 'waitingDays'> {
    if (!since) return { since: null, waitingDays: null };
    const ms = this.tva.now().getTime() - new Date(since).getTime();
    return { since: iso(since), waitingDays: Math.max(0, Math.floor(ms / DAY_MS)) };
  }

  private blank(kind: ApprovalKind, id: string): TeamApprovalRow {
    return { kind, id, ticketId: null, number: null, title: null, leave: null, correction: null, personId: null, person: null, department: null, shared: null, since: null, waitingDays: null };
  }

  private ticketRow(kind: 'review' | 'signoff', t: any, since: Iso, shared: TeamApprovalRow['shared'], person: any): TeamApprovalRow {
    return { ...this.blank(kind, t.id), ticketId: t.id, number: t.ticketId ?? null, title: t.title ?? null, personId: person?.id ?? null, person: person?.name ?? null, shared, ...this.waiting(since) };
  }

  private leaveRow(l: any, since: Iso): TeamApprovalRow {
    const day = (d: Iso) => (d ? formatInTimeZone(new Date(d), 'UTC', 'yyyy-MM-dd') : '');
    return {
      ...this.blank('leave', l.id),
      leave: { from: day(l.startDate), to: day(l.endDate), days: typeof l.duration === 'number' ? l.duration : null, halfDay: l.isHalfDay === true, stage: l.approvalStage ?? null },
      personId: l.user?.id ?? l.userId ?? null,
      person: l.user?.name ?? null,
      department: l.user?.department?.name ?? null,
      shared: l.approvalStage === 'HR_REVIEW' ? 'hr' : null,
      ...this.waiting(since),
    };
  }

  private correctionRow(c: any): TeamApprovalRow {
    return {
      ...this.blank('correction', c.id),
      correction: { date: formatInTimeZone(new Date(c.date), 'UTC', 'yyyy-MM-dd'), type: String(c.requestType ?? '') },
      personId: c.user?.id ?? c.userId ?? null,
      person: c.user?.name ?? null,
      shared: 'reviewers',
      ...this.waiting(c.createdAt),
    };
  }

  private assetRow(a: any): TeamApprovalRow {
    const items = Array.isArray(a.items) ? a.items.filter(Boolean).join(', ') : '';
    return {
      ...this.blank('asset', a.id),
      ticketId: a.ticketId ?? null,
      number: a.code ?? null,
      title: [a.kindLabel, items].filter(Boolean).join(' · ') || null,
      person: a.requester ?? null,
      department: a.department ?? null,
      ...this.waiting(a.createdAt),
    };
  }

  /** The person's department name, a label only. */
  private async addDepartments(rows: TeamApprovalRow[]) {
    const ids = [...new Set(rows.filter((r) => r.personId && !r.department).map((r) => r.personId!))];
    if (!ids.length) return;
    const users = await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, department: { select: { name: true } } } });
    const dept = new Map(users.map((u: any) => [u.id, u.department?.name ?? null]));
    for (const r of rows) if (r.personId && !r.department) r.department = dept.get(r.personId) ?? null;
  }
}
