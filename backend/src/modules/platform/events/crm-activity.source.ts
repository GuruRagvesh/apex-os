import { Injectable } from '@nestjs/common';
import { SalesCrmAuthorizationService } from '../../business/sales-crm/access/sales-crm-authorization.service';
import { AuditFeedFilter, AuditFeedItem, AuditReaderService } from '../../business/sales-crm/audit/audit-reader.service';
import { catalogueFilterOptions, recordTypeName } from '../../business/sales-crm/audit/audit-catalogue';

/**
 * Lead events Apex also writes to its own event table, at the same moment as the Sales CRM entry. Where the CRM entry is shown,
 * these are left out so one change is one line.
 */
export const LEAD_EVENTS_ALSO_IN_CRM = ['LEAD_CREATED', 'LEAD_UPDATED', 'LEAD_OWNER_CHANGED', 'LEAD_ACTIVITY_ADDED', 'LEAD_FOLLOWUP_ADDED'];

export interface FilterOption {
  value: string;
  label: string;
}

/**
 * The Sales CRM activity log inside the Apex activity log (owner, 17 Dec 2026). What a person sees is decided by the CRM's own
 * reader: their `crm.audit.view` scope and its redaction, evaluated fresh on every request. No CRM access, no CRM rows.
 */
@Injectable()
export class CrmActivitySource {
  constructor(
    private readonly authorization: SalesCrmAuthorizationService,
    private readonly reader: AuditReaderService,
  ) {}

  async open(user: any, filter: AuditFeedFilter) {
    return this.reader.feed(await this.withEntitlement(user), filter);
  }

  /** The choices of the Action and Record type filters, or none without access. */
  async filterOptions(user: any): Promise<{ actions: FilterOption[]; recordTypes: FilterOption[] }> {
    const entitled = await this.withEntitlement(user);
    if (!entitled.salesCrmEntitlement?.actions?.includes('crm.audit.view')) return { actions: [], recordTypes: [] };
    const options = catalogueFilterOptions();
    const labels = new Map(options.actions.map((entry) => [entry.action, entry.source === 'legacy' ? `${entry.label.replace(/ \(former CRM\)$/, '')} (former CRM)` : entry.label]));
    return {
      actions: [...labels].map(([value, label]) => ({ value, label })),
      recordTypes: options.entityTypes.map(({ key }) => ({ value: key, label: crmRecordType(key) })),
    };
  }

  private async withEntitlement(user: any) {
    return { ...user, salesCrmEntitlement: await this.authorization.snapshot(user.id) };
  }
}

/** "Settings" alone would read as Apex's own settings in this log. */
const crmRecordType = (entityType: string) => (entityType === 'settings' ? 'CRM settings' : recordTypeName(entityType));

/** A CRM entry in the shape of an Apex event, so one list can show both. */
export function crmEvent(item: AuditFeedItem, timeAgo: string) {
  return {
    id: `crm.${item.recordId}`,
    origin: 'sales_crm' as const,
    formerCrm: item.source === 'legacy',
    action: item.action,
    description: item.actionLabel,
    actorId: item.actor.id ?? null,
    actor: { id: item.actor.id ?? null, name: item.actor.name, avatar: null },
    category: 'sales',
    severity: item.severity,
    entityType: item.entityType,
    recordType: crmRecordType(item.entityType),
    entityId: item.entityId,
    entityUrl: item.entityType === 'lead' && item.entityId && item.source === 'apex' ? `/sales-crm/leads?leadId=${item.entityId}` : null,
    status: item.status,
    timestamp: item.occurredAt,
    timeAgo,
    fromState: null,
    toState: null,
    beforeValue: item.before,
    afterValue: item.after,
    metadata: item.metadata,
    ip: item.ipAddress,
    device: item.userAgent,
  };
}
