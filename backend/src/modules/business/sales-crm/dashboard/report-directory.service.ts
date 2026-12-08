import { BadRequestException, ConflictException, ForbiddenException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../../prisma/prisma.service';
import { SALES_CRM_ERROR } from '../access/sales-crm-access.constants';
import { DeleteDirectoryItemsDto, UpdateDirectoryPreferencesDto } from './dto/report-directory.dto';
import {
  DirectoryItem,
  DirectoryPreferences,
  PREFERENCE_KEYS,
  applyPreferenceChange,
  authorisedDirectoryItems,
  canOpenDirectory,
  directoryPreferenceKey,
  readPreferences,
  visiblePreferences,
} from './report-directory';

const REFUSED = { code: SALES_CRM_ERROR.ACTION_REQUIRED, message: 'This view is not part of your Sales CRM access' };
const ITEM_REFUSED = { code: SALES_CRM_ERROR.ACTION_REQUIRED, message: 'One or more of these reports is not part of your Sales CRM access' };
const BUILT_IN_DELETE = { code: SALES_CRM_ERROR.ACTION_REQUIRED, message: 'Built-in reports and analytics pages cannot be deleted. Only a report\'s owner can delete it.' };

/**
 * The Analytics and Reports directory (2026-12-08): the reports and analytics pages the caller may open, with the caller's own likes,
 * pins and hidden items. Preferences live in the existing per-user AppSetting storage under the caller's own key, so one person's
 * choices never change another person's directory, and they never touch a report's contents or any CRM record.
 */
@Injectable()
export class ReportDirectoryService {
  constructor(private readonly prisma: PrismaService) {}

  private items(user: any): DirectoryItem[] {
    const actions: string[] = user?.salesCrmEntitlement?.actions ?? [];
    if (!user?.id || !canOpenDirectory(actions)) throw new ForbiddenException(REFUSED);
    return authorisedDirectoryItems(actions, user.id);
  }

  private async stored(userId: string, db: Pick<PrismaService, 'appSetting'> = this.prisma): Promise<DirectoryPreferences> {
    const row = await db.appSetting.findUnique({ where: { key: directoryPreferenceKey(userId) }, select: { value: true } });
    return readPreferences(row?.value);
  }

  async get(user: any) {
    const items = this.items(user);
    return { items, preferences: visiblePreferences(await this.stored(user.id), items) };
  }

  /** Every named id must be an item the caller may open now; anything else is refused before anything is written. */
  private authorised(items: DirectoryItem[], ids: string[]): DirectoryItem[] {
    const byId = new Map(items.map((item) => [item.id, item]));
    const unique = [...new Set(ids)];
    if (unique.some((id) => !byId.has(id))) throw new ForbiddenException(ITEM_REFUSED);
    return unique.map((id) => byId.get(id)!);
  }

  async update(dto: UpdateDirectoryPreferencesDto, user: any) {
    const items = this.items(user);
    const change = Object.fromEntries(PREFERENCE_KEYS.filter((key) => typeof dto[key] === 'boolean').map((key) => [key, dto[key] as boolean]));
    if (Object.keys(change).length === 0) throw new BadRequestException('Say which state to change: liked, pinned or hidden');
    const ids = this.authorised(items, dto.ids).map((item) => item.id);
    const key = directoryPreferenceKey(user.id);
    // Read, change and write in one serializable transaction (the pattern of the per-user preferences in users.service), so two quick
    // presses never lose one another's change.
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const saved = await this.prisma.$transaction(async (tx) => {
          const next = applyPreferenceChange(await this.stored(user.id, tx), ids, change);
          const value = next as unknown as Prisma.InputJsonValue;
          await tx.appSetting.upsert({ where: { key }, create: { key, value, updatedBy: user.id }, update: { value, updatedBy: user.id } });
          return next;
        }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
        return { items, preferences: visiblePreferences(saved, items) };
      } catch (error: any) {
        if (attempt === 2 || !['P2034', 'P2002'].includes(error?.code)) throw error;
      }
    }
    throw new ConflictException('Could not save your report preferences; please retry');
  }

  /**
   * Deletes report definitions the caller owns. Every item today is built in and has no owner, so every request is refused and nothing
   * is written. A report definition is never a CRM record: deleting one must never touch leads, activities, follow-ups or any other data.
   */
  async remove(dto: DeleteDirectoryItemsDto, user: any): Promise<never> {
    // Validates every id against the caller's own directory first (an unknown or unauthorised id is refused the same way).
    this.authorised(this.items(user), dto.ids);
    // No item can be deleted yet (all are built in, `canDelete` is false). Refuse rather than pretend to delete.
    throw new ForbiddenException(BUILT_IN_DELETE);
  }
}
