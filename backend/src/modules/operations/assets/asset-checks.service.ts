import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';

const CLOSE_AS = ['DONE', 'NOT_NEEDED'] as const;

/** Sheet by sheet, then row 2 before row 10 (rows are text). */
const bySheetRow = (a: { sheet: string; row: string | null }, b: { sheet: string; row: string | null }) =>
  a.sheet.localeCompare(b.sheet) || (Number(a.row) || 0) - (Number(b.row) || 0);

/**
 * Inventory's "To check" list (asset_check_items): items from imported asset
 * sheets that HR fixes in the app, then closes. The controller checks the
 * caller is HR, an admin or the super admin (assertCanRegister).
 */
@Injectable()
export class AssetChecksService {
  constructor(private readonly prisma: PrismaService) {}

  /** Open items in sheet and row order, then the last 200 closed ones. */
  async list() {
    const [open, closed] = await Promise.all([
      this.prisma.assetCheckItem.findMany({ where: { status: 'OPEN' } }).then((rows) => rows.sort(bySheetRow)),
      this.prisma.assetCheckItem.findMany({ where: { status: { not: 'OPEN' } }, orderBy: { closedAt: 'desc' }, take: 200 }),
    ]);
    const shape = (x: any) => ({
      id: x.id, source: x.source, sheet: x.sheet, row: x.row, assetCode: x.assetCode, person: x.person, text: x.text,
      status: x.status, closedByName: x.closedByName, closedAt: x.closedAt?.toISOString() ?? null, createdAt: x.createdAt.toISOString(),
    });
    // The Asset IDs with something open, so the register can mark them.
    const openCodes = [...new Set(open.map((x) => x.assetCode).filter(Boolean))] as string[];
    return { open: open.map(shape), closed: closed.map(shape), openCodes };
  }

  /** Done (fixed in Apex) or Not needed; Reopen puts it back on the list. */
  async setStatus(id: string, status: unknown, actor: { id: string; name: string }) {
    const next = String(status ?? '').toUpperCase();
    if (![...CLOSE_AS, 'OPEN'].includes(next)) throw new BadRequestException('Status must be DONE, NOT_NEEDED or OPEN.');
    const item = await this.prisma.assetCheckItem.findUnique({ where: { id }, select: { id: true, status: true } });
    if (!item) throw new NotFoundException('This item is no longer on the list.');
    const closing = next !== 'OPEN';
    await this.prisma.assetCheckItem.update({
      where: { id },
      data: { status: next, closedById: closing ? actor.id : null, closedByName: closing ? actor.name : null, closedAt: closing ? new Date() : null },
    });
    await this.prisma.assetAuditEvent.create({ data: { actorId: actor.id, actorName: actor.name, entityType: 'CHECK_ITEM', entityId: id, action: `CHECK_${next}`, metadata: { from: item.status } } });
    return { id, status: next };
  }
}
