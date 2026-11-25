import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../prisma/prisma.service';
import { SalesCrmAuditService } from '../common/sales-crm-audit.service';
import { SALES_CRM_ERROR } from '../common/sales-crm-errors';
import { lockSettingsName } from '../common/sales-crm-row-locks';
import { requireReason, SETTINGS_AUDIT_ENTITY } from './crm-configuration.service';
import { SettingsVersionsQueryDto, UpdateCompanyProfileDto } from './dto/settings.dto';
import { COMPANY_PROFILE_DOCUMENT, historyEntry, insertSnapshot, latestSnapshotVersion, listSnapshots } from './settings-documents.repository';
import { CRM_PERSON } from '../common/sales-crm-person';
import { crmDisplayName } from '../common/sales-crm-person';

export const COMPANY_PROFILE_KEY = 'default';
export const COMPANY_PROFILE_UPDATED_ACTION = 'crm.settings.company_profile_updated';
const PROFILE_FIELDS = ['companyName', 'companyAddress', 'timezone', 'currency', 'contactDetails'] as const;
type ProfileField = (typeof PROFILE_FIELDS)[number];
type ProfileValues = Record<ProfileField, string>;

export function isIanaTimeZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

function profileStale(currentUpdatedAt: Date | null): ConflictException {
  return new ConflictException({
    code: SALES_CRM_ERROR.SETTINGS_STALE,
    message: 'The company profile was changed by someone else. Reload it and try again.',
    currentUpdatedAt: currentUpdatedAt ? currentUpdatedAt.toISOString() : null,
  });
}

/**
 * Company profile (WP-18 routes 6-8, R04). The table has no version column, so the stale check compares `updatedAt` to
 * the value the client read (millisecond precision, as returned). Writers are serialised by a settings advisory lock,
 * which also covers creating the first row and numbering the immutable `company-profile@vNNNNNN` snapshots.
 */
@Injectable()
export class CompanyProfileService {
  constructor(private readonly prisma: PrismaService, private readonly audit: SalesCrmAuditService) {}

  async get() {
    const row = await this.prisma.salesCrmCompanyProfile.findUnique({ where: { key: COMPANY_PROFILE_KEY }, include: { updatedBy: CRM_PERSON } });
    return row ? present(row) : { exists: false as const };
  }

  async update(dto: UpdateCompanyProfileDto, actorId: string) {
    const reason = requireReason(dto.reason);
    if (!isIanaTimeZone(dto.timezone)) {
      throw new BadRequestException({ code: SALES_CRM_ERROR.SETTINGS_INVALID, message: 'The company profile is not valid.', errors: [{ path: 'timezone', message: 'must be an IANA time zone' }] });
    }
    const expected = dto.expectedUpdatedAt === null ? null : new Date(dto.expectedUpdatedAt);
    const values: ProfileValues = { companyName: dto.companyName, companyAddress: dto.companyAddress, timezone: dto.timezone, currency: dto.currency, contactDetails: dto.contactDetails };

    return this.prisma.$transaction(async (tx) => {
      await lockSettingsName(tx, COMPANY_PROFILE_DOCUMENT);
      const current = await tx.salesCrmCompanyProfile.findUnique({ where: { key: COMPANY_PROFILE_KEY } });
      if (!current) {
        if (expected !== null) throw profileStale(null);
      } else if (expected === null || expected.getTime() !== current.updatedAt.getTime()) {
        throw profileStale(current.updatedAt);
      }

      const before: ProfileValues | null = current ? pickProfile(current) : null;
      const changed = PROFILE_FIELDS.filter((field) => before?.[field] !== values[field]);
      // No-op: an identical save writes nothing and returns the current profile.
      if (current && changed.length === 0) return this.read(tx);

      if (current) await tx.salesCrmCompanyProfile.update({ where: { key: COMPANY_PROFILE_KEY }, data: { ...values, updatedById: actorId } });
      else await tx.salesCrmCompanyProfile.create({ data: { key: COMPANY_PROFILE_KEY, ...values, updatedById: actorId } });

      const version = (await latestSnapshotVersion(tx, COMPANY_PROFILE_DOCUMENT)) + 1;
      await insertSnapshot(tx, { documentKey: COMPANY_PROFILE_DOCUMENT, version, actorId, changeType: current ? 'update' : 'create', reason, snapshot: { ...values } });
      await this.audit.record(
        {
          actorId,
          action: COMPANY_PROFILE_UPDATED_ACTION,
          entityType: SETTINGS_AUDIT_ENTITY,
          entityId: COMPANY_PROFILE_DOCUMENT,
          before: before ? Object.fromEntries(changed.map((field) => [field, before[field]])) : null,
          after: Object.fromEntries(changed.map((field) => [field, values[field]])),
          metadata: { reason, changedFields: changed, version },
        },
        tx,
      );
      return this.read(tx);
    });
  }

  async versions(query: SettingsVersionsQueryDto) {
    const page = await listSnapshots(this.prisma, COMPANY_PROFILE_DOCUMENT, { cursor: query.cursor, limit: query.limit ?? 20 });
    return { items: page.items.map((row) => historyEntry(row, true)), nextCursor: page.nextCursor };
  }

  private async read(db: any) {
    const row = await db.salesCrmCompanyProfile.findUnique({ where: { key: COMPANY_PROFILE_KEY }, include: { updatedBy: CRM_PERSON } });
    return row ? present(row) : { exists: false as const };
  }
}

function pickProfile(row: any): ProfileValues {
  return { companyName: row.companyName, companyAddress: row.companyAddress, timezone: row.timezone, currency: row.currency, contactDetails: row.contactDetails };
}

function present(row: any) {
  return {
    exists: true as const,
    ...pickProfile(row),
    updatedAt: row.updatedAt.toISOString(),
    updatedBy: row.updatedBy ? { id: row.updatedBy.id, name: crmDisplayName(row.updatedBy) ?? row.updatedBy.name } : null,
  };
}
