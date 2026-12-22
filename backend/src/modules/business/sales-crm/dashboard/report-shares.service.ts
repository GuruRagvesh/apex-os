import { createHash, randomBytes } from 'crypto';
import { BadRequestException, ForbiddenException, GoneException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../../../prisma/prisma.service';
import { USER_ROW_WITH_ROLE_AND_DEPARTMENT } from '../../../../common/prisma/user-row-select';
import { SalesCrmAuthorizationService } from '../access/sales-crm-authorization.service';
import { SALES_CRM_ENTITLEMENT_KEY } from '../access/sales-crm-access.guard';
import { isLeadReportSlug } from './lead-reports.service';

/**
 * Share links for the Sales CRM lead reports (owner, 22 Dec 2026). Anyone with the link opens the report as a web page, with its
 * filters and Build Report, without signing in. The page answers as the person who shared it would see it: their Sales CRM scope,
 * checked again on every request, so a link stops working when that person loses report access, leaves, or the link is revoked or
 * expires.
 *
 * Only a SHA-256 hash of the token is stored (in app settings, key `sales-crm-report-share:<hash>`), never the token itself.
 */
const PREFIX = 'sales-crm-report-share:';
export const SHARE_EXPIRY_DAYS = [1, 7, 30] as const;
const REPORT_ACTIONS = ['crm.workspace.open', 'dashboard.analytics.view', 'dashboard.reports.view'] as const;

export interface ReportShareRecord { slug: string; title: string; userId: string; createdAt: string; expiresAt: string; revokedAt?: string | null }

const hashOf = (token: string) => createHash('sha256').update(token).digest('hex');
const GONE = 'This shared report link has expired or was turned off. Ask the person who shared it for a new link.';

@Injectable()
export class ReportSharesService {
  constructor(private readonly prisma: PrismaService, private readonly authz: SalesCrmAuthorizationService) {}

  async create(user: any, body: { slug: string; title?: string; expiresInDays?: number }, now = new Date()) {
    if (!isLeadReportSlug(body.slug)) throw new NotFoundException('Report not found');
    const days = SHARE_EXPIRY_DAYS.includes(body.expiresInDays as any) ? body.expiresInDays! : 7;
    const token = randomBytes(24).toString('base64url');
    const id = hashOf(token);
    const record: ReportShareRecord = {
      slug: body.slug,
      title: String(body.title ?? body.slug).slice(0, 120),
      userId: user.id,
      createdAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + days * 86_400_000).toISOString(),
      revokedAt: null,
    };
    await this.prisma.appSetting.create({ data: { key: PREFIX + id, value: record as any, updatedBy: user.id } });
    return { id, token, slug: record.slug, expiresAt: record.expiresAt };
  }

  /** The links this person made for one report that still work. */
  async mine(user: any, slug: string, now = new Date()) {
    const rows = await this.prisma.appSetting.findMany({ where: { key: { startsWith: PREFIX }, updatedBy: user.id }, select: { key: true, value: true } });
    return rows
      .map((row) => ({ id: row.key.slice(PREFIX.length), ...(row.value as unknown as ReportShareRecord) }))
      .filter((share) => share.slug === slug && share.userId === user.id && !share.revokedAt && new Date(share.expiresAt) > now)
      .map(({ id, slug: s, createdAt, expiresAt }) => ({ id, slug: s, createdAt, expiresAt }));
  }

  async revoke(user: any, id: string, now = new Date()) {
    if (!/^[a-f0-9]{64}$/.test(id)) throw new BadRequestException('Unknown link');
    const row = await this.prisma.appSetting.findUnique({ where: { key: PREFIX + id } });
    const share = row?.value as unknown as ReportShareRecord | undefined;
    if (!row || !share || share.userId !== user.id) throw new NotFoundException('Unknown link');
    await this.prisma.appSetting.update({ where: { key: PREFIX + id }, data: { value: { ...share, revokedAt: now.toISOString() } as any } });
    return { id, revoked: true };
  }

  /**
   * Opens a link: the share and the person who shared it, loaded the way a signed-in request loads them (active, not past their
   * last day), with their Sales CRM entitlement evaluated now. Anything that no longer holds closes the link.
   */
  async open(token: string, now = new Date()): Promise<{ share: ReportShareRecord; user: any; sharedBy: string }> {
    if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{20,64}$/.test(token)) throw new NotFoundException(GONE);
    const row = await this.prisma.appSetting.findUnique({ where: { key: PREFIX + hashOf(token) } });
    const share = row?.value as unknown as ReportShareRecord | undefined;
    if (!share || !isLeadReportSlug(share.slug)) throw new NotFoundException(GONE);
    if (share.revokedAt || new Date(share.expiresAt) <= now) throw new GoneException(GONE);
    const found = await this.prisma.user.findUnique({ where: { id: share.userId }, select: USER_ROW_WITH_ROLE_AND_DEPARTMENT });
    const accessEndsAt = (found as any)?.accessEndsAt as Date | null | undefined;
    if (!found || !found.isActive || (found as any).isSystemAccount || (accessEndsAt && accessEndsAt <= now)) throw new GoneException(GONE);
    const { password: _password, ...user } = found as typeof found & { password?: string };
    const entitlement = await this.authz.snapshot(share.userId, now);
    if (!entitlement.hasWorkspaceAccess || REPORT_ACTIONS.some((action) => !entitlement.actions.includes(action))) throw new ForbiddenException(GONE);
    const sharer: any = { ...user, viewDepartmentId: null, [SALES_CRM_ENTITLEMENT_KEY]: entitlement };
    // A shared page never merges, deletes or exports: it reads.
    sharer[SALES_CRM_ENTITLEMENT_KEY] = { ...entitlement, actions: entitlement.actions.filter((a) => !/merge|delete|export/i.test(a)) };
    return { share, user: sharer, sharedBy: (user as any).name ?? 'A colleague' };
  }
}
