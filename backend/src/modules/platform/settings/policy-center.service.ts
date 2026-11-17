import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { EventLoggerService } from '../../../common/services/event-logger.service';
import { PrismaService } from '../../../prisma/prisma.service';
import { findPolicyCatalogItem, POLICY_CENTER_CATALOG } from './policy-center.catalog';
import { SettingsService } from './settings.service';
import { PolicyVersionService } from '../attendance/policy/policy-version.service';
import { PolicyAuthorizationError, PolicyImmutableError, PolicySelfApprovalError, PolicyTransitionError } from '../attendance/policy/policy-version.types';

const POLICY_CENTER_VERSION = 1;
type PolicyDomain = 'COMPANY' | 'SYSTEM';
const SYSTEM_POLICIES = [
  { key: 'system-leave', title: 'Leave rules', summary: 'Role allocations and the legacy working week.', setting: 'leave_policy' },
  { key: 'system-work-schedule', title: 'Work schedule', summary: 'Workday timing and automatic close.', setting: 'workday_policy' },
  { key: 'system-ticket-types', title: 'Ticket classification', summary: 'Department and global ticket types and subtypes.', setting: null },
  { key: 'system-service-levels', title: 'Service levels', summary: 'Execution and review targets by priority.', setting: 'sla' },
] as const;
const RULE_KEYS = new Set<string>(SYSTEM_POLICIES.map((policy) => policy.key));
const CUSTOM_COMPANY_KEY = /^company-custom-[a-z0-9-]{8,80}$/;

function ruleObject(value: unknown, name: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new BadRequestException(`${name} must be an object`);
  return value as Record<string, unknown>;
}

function boundedInt(value: unknown, name: string, max: number, min = 0): number {
  if (!Number.isInteger(value) || Number(value) < min || Number(value) > max) throw new BadRequestException(`${name} must be a whole number from ${min} to ${max}`);
  return Number(value);
}

function time(value: unknown, name: string): string {
  if (typeof value !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) throw new BadRequestException(`${name} must use HH:mm`);
  return value;
}

type ClassificationSubtype = { id: string | null; name: string; order: number };
type ClassificationType = { id: string | null; name: string; departmentId: string | null; isGlobal: boolean; order: number; subtypes: ClassificationSubtype[] };
type ClassificationConfig = { baseFingerprint: string; types: ClassificationType[] };

function classificationRows(rows: any[]): ClassificationType[] {
  return rows.map((row) => ({
    id: row.id, name: row.name, departmentId: row.departmentId, isGlobal: row.isGlobal, order: row.order,
    subtypes: row.subtypes.map((subtype: any) => ({ id: subtype.id, name: subtype.name, order: subtype.order }))
      .sort((a: ClassificationSubtype, b: ClassificationSubtype) => a.id!.localeCompare(b.id!)),
  })).sort((a, b) => a.id!.localeCompare(b.id!));
}

function classificationFingerprint(types: ClassificationType[]): string {
  return JSON.stringify(types);
}

function classificationConfig(value: unknown): ClassificationConfig {
  const input = ruleObject(value, 'Ticket classification');
  if (typeof input.baseFingerprint !== 'string' || !Array.isArray(input.types) || input.types.length > 1000) {
    throw new BadRequestException('Ticket classification needs a current baseline and up to 1000 types');
  }
  const typeIds = new Set<string>();
  const subtypeIds = new Set<string>();
  const names = new Set<string>();
  const types = input.types.map((value) => {
    const row = ruleObject(value, 'Ticket type');
    const id = row.id == null ? null : cleanText(row.id, 'Ticket type ID', 100);
    if (id && typeIds.has(id)) throw new BadRequestException('Duplicate ticket type ID');
    if (id) typeIds.add(id);
    const name = cleanText(row.name, 'Ticket type name', 100);
    const departmentId = row.departmentId == null ? null : cleanText(row.departmentId, 'Department ID', 100);
    if (typeof row.isGlobal !== 'boolean' || row.isGlobal !== (departmentId === null)) throw new BadRequestException('Ticket type must be global or belong to one department');
    const uniqueName = `${departmentId ?? 'global'}:${name.toLocaleLowerCase()}`;
    if (names.has(uniqueName)) throw new BadRequestException('Duplicate ticket type name in a department');
    names.add(uniqueName);
    if (!Array.isArray(row.subtypes) || row.subtypes.length > 500) throw new BadRequestException('Ticket type has too many subtypes');
    const subtypeNames = new Set<string>();
    const subtypes = row.subtypes.map((value: unknown) => {
      const subtype = ruleObject(value, 'Ticket subtype');
      const subtypeId = subtype.id == null ? null : cleanText(subtype.id, 'Ticket subtype ID', 100);
      if (subtypeId && subtypeIds.has(subtypeId)) throw new BadRequestException('Duplicate ticket subtype ID');
      if (subtypeId) subtypeIds.add(subtypeId);
      const subtypeName = cleanText(subtype.name, 'Ticket subtype name', 100);
      if (subtypeNames.has(subtypeName.toLocaleLowerCase())) throw new BadRequestException('Duplicate ticket subtype name');
      subtypeNames.add(subtypeName.toLocaleLowerCase());
      return { id: subtypeId, name: subtypeName, order: boundedInt(subtype.order, 'Ticket subtype order', 100000) };
    });
    return { id, name, departmentId, isGlobal: row.isGlobal, order: boundedInt(row.order, 'Ticket type order', 100000), subtypes };
  });
  return { baseFingerprint: input.baseFingerprint, types };
}

function validateSystemConfig(key: string, value: unknown): Record<string, unknown> {
  const config = ruleObject(value, 'Rule settings');
  if (key === 'system-leave') {
    const quotas = ruleObject(config.quotas, 'Leave quotas');
    const allowed = ['EMPLOYEE', 'TEAM_LEAD', 'MANAGER', 'INTERN'];
    if (Object.keys(quotas).some((role) => !allowed.includes(role))) throw new BadRequestException('Unknown leave role');
    const days = Object.fromEntries(allowed.map((role) => [role, boundedInt(quotas[role], `${role} quota`, 365)]));
    if (!['Mon–Fri', 'Mon–Sat', 'Mon–Sun'].includes(String(config.workingDays))) throw new BadRequestException('Unsupported legacy working week');
    return { quotas: days, workingDays: config.workingDays };
  }
  if (key === 'system-work-schedule') {
    const employee = ruleObject(config.employeeTiming, 'Employee timing');
    const lead = ruleObject(config.tlTiming, 'Team lead timing');
    const manager = ruleObject(config.managerTiming, 'Manager timing');
    const timezone = String(config.timezone ?? '');
    try { new Intl.DateTimeFormat('en', { timeZone: timezone }); } catch { throw new BadRequestException('Invalid timezone'); }
    if (typeof config.autoClose !== 'boolean' || typeof employee.flexible !== 'boolean' || typeof manager.flexible !== 'boolean') throw new BadRequestException('Timing switches must be true or false');
    return {
      timezone,
      minimumWorkdayMinutes: boundedInt(config.minimumWorkdayMinutes, 'Minimum workday', 1440, 1),
      employeeTiming: { start: time(employee.start, 'Employee start'), end: time(employee.end, 'Employee end'), flexible: employee.flexible },
      tlTiming: { entryStart: time(lead.entryStart, 'Team lead entry start'), entryEnd: time(lead.entryEnd, 'Team lead entry end'), exitStart: time(lead.exitStart, 'Team lead exit start'), exitEnd: time(lead.exitEnd, 'Team lead exit end'), minimumWorkdayMinutes: boundedInt(lead.minimumWorkdayMinutes, 'Team lead minimum workday', 1440, 1) },
      managerTiming: { flexible: manager.flexible },
      autoClose: config.autoClose,
      autoCloseTime: time(config.autoCloseTime, 'Automatic close time'),
    };
  }
  if (key === 'system-service-levels') {
    const execution = ruleObject(config.execution, 'Execution targets');
    const review = ruleObject(config.review, 'Review targets');
    const priorities = ['URGENT', 'HIGH', 'MEDIUM', 'LOW'];
    const targets = (rows: Record<string, unknown>, name: string) => {
      if (Object.keys(rows).some((priority) => !priorities.includes(priority))) throw new BadRequestException(`Unknown ${name} priority`);
      return Object.fromEntries(priorities.map((priority) => [priority, boundedInt(rows[priority], `${name} ${priority}`, 720, 1)]));
    };
    return { execution: targets(execution, 'Execution'), review: targets(review, 'Review') };
  }
  if (key === 'system-ticket-types') return classificationConfig(config);
  throw new BadRequestException('Unknown system rule');
}

function companyEffectiveDate(): Date {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: process.env.COMPANY_TIMEZONE || 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  const value = (type: string) => parts.find((part) => part.type === type)?.value;
  return new Date(`${value('year')}-${value('month')}-${value('day')}T00:00:00.000Z`);
}

function futurePolicyDate(value: unknown): Date {
  const date = String(value ?? '');
  const parsed = new Date(`${date}T00:00:00.000Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date || parsed < companyEffectiveDate()) {
    throw new BadRequestException('Choose a valid effective date from today onward');
  }
  return parsed;
}

function leaveVersionFields(value: any) {
  const input = ruleObject(value, 'Leave policy values');
  // New paid requests use the annual pool. Historical Casual/Sick fields are
  // carried into new versions by PolicyVersionService but are not edited here.
  const allowed = [
    'name', 'totalPaidLeaves', 'standardLeaveMinimumNoticeDays', 'compOffExpiryDays',
    'lwpAfterBalanceExhausted', 'approvedLeavePriorityOverAbsent', 'weeklyOffExcluded', 'holidaysExcluded',
    'firstHalfInEarliest', 'firstHalfInLatest', 'firstHalfRequiredPresenceMinutes',
    'secondHalfInEarliest', 'secondHalfInLatest', 'secondHalfOutTime',
  ];
  if (Object.keys(input).some((key) => !allowed.includes(key))) throw new BadRequestException('Unknown leave policy field');
  for (const key of ['lwpAfterBalanceExhausted', 'approvedLeavePriorityOverAbsent', 'weeklyOffExcluded', 'holidaysExcluded']) {
    if (typeof input[key] !== 'boolean') throw new BadRequestException(`${key} must be true or false`);
  }
  const firstHalfInEarliest = time(input.firstHalfInEarliest, 'First-half entry start');
  const firstHalfInLatest = time(input.firstHalfInLatest, 'First-half entry end');
  const secondHalfInEarliest = time(input.secondHalfInEarliest, 'Second-half entry start');
  const secondHalfInLatest = time(input.secondHalfInLatest, 'Second-half entry end');
  const secondHalfOutTime = time(input.secondHalfOutTime, 'Second-half exit');
  if (firstHalfInEarliest > firstHalfInLatest || secondHalfInEarliest > secondHalfInLatest || secondHalfInLatest >= secondHalfOutTime) {
    throw new BadRequestException('Half-day times must be in chronological order');
  }
  return {
    name: cleanText(input.name, 'Leave policy name', 200),
    totalPaidLeaves: boundedInt(input.totalPaidLeaves, 'Total paid leave', 365),
    standardLeaveMinimumNoticeDays: boundedInt(input.standardLeaveMinimumNoticeDays, 'Notice days', 90),
    compOffExpiryDays: boundedInt(input.compOffExpiryDays, 'Comp Off expiry', 365, 1),
    lwpAfterBalanceExhausted: input.lwpAfterBalanceExhausted,
    approvedLeavePriorityOverAbsent: input.approvedLeavePriorityOverAbsent,
    weeklyOffExcluded: input.weeklyOffExcluded,
    holidaysExcluded: input.holidaysExcluded,
    firstHalfInEarliest, firstHalfInLatest,
    firstHalfRequiredPresenceMinutes: boundedInt(input.firstHalfRequiredPresenceMinutes, 'First-half presence', 720, 1),
    secondHalfInEarliest, secondHalfInLatest, secondHalfOutTime,
  };
}

function canEdit(user: any, domain: PolicyDomain): boolean {
  const role = user?.role?.name ?? user?.role;
  return domain === 'SYSTEM'
    ? role === 'SUPER_ADMIN'
    : role === 'SUPER_ADMIN' || role === 'ADMIN' || user?.isHR === true;
}

function assertDomain(value: unknown): PolicyDomain {
  if (value !== 'COMPANY' && value !== 'SYSTEM') throw new BadRequestException('Invalid policy domain');
  return value;
}

function cleanText(value: unknown, name: string, max = 10000): string {
  if (typeof value !== 'string' || !value.trim() || value.length > max) {
    throw new BadRequestException(`${name} must contain 1 to ${max} characters`);
  }
  return value.trim();
}

function cleanLines(value: unknown, name: string): string[] {
  if (!Array.isArray(value) || value.length > 100 || value.some((line) => typeof line !== 'string' || !line.trim() || line.length > 3000)) {
    throw new BadRequestException(`${name} must be a list of policy statements`);
  }
  return value.map((line) => line.trim());
}

function cleanContent(value: any): any {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new BadRequestException('Policy content is required');
  if (value.documentSections !== undefined) {
    if (!Array.isArray(value.documentSections) || value.documentSections.length < 1 || value.documentSections.length > 100 ||
        value.documentSections.some((section: any) => typeof section?.number !== 'string' || !section.number.trim() || typeof section?.title !== 'string' || !section.title.trim() ||
          !Array.isArray(section.parts) || section.parts.length > 100 || section.parts.some((part: any) =>
            typeof part?.number !== 'string' || typeof part?.title !== 'string' || typeof part?.text !== 'string' || !part.text.trim() || part.text.length > 20000))) {
      throw new BadRequestException('Invalid document sections');
    }
    return { documentSections: value.documentSections.map((section: any) => ({
      number: section.number, title: section.title.trim(), parts: section.parts.map((part: any) => ({
        number: part.number, title: part.title.trim(), text: part.text.trim(),
      })),
    })) };
  }
  const statements = {
    rules: cleanLines(value.rules, 'Rules'),
    process: cleanLines(value.process, 'Process'),
    examples: cleanLines(value.examples, 'Examples'),
  };
  if (!statements.rules.length && !statements.process.length) throw new BadRequestException('A company policy needs rules or process steps');
  return statements;
}

@Injectable()
export class PolicyCenterService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly eventLogger: EventLoggerService,
    private readonly settings: SettingsService,
    private readonly policyVersions: PolicyVersionService,
  ) {}

  private async ticketClassificationSnapshot(db: any = this.prisma): Promise<ClassificationConfig> {
    const rows = await db.taskType.findMany({
      include: { subtypes: true }, orderBy: { id: 'asc' },
    });
    const types = classificationRows(rows);
    return { baseFingerprint: classificationFingerprint(types), types };
  }

  private async assertClassificationBaseline(config: ClassificationConfig, db: any = this.prisma) {
    const live = await this.ticketClassificationSnapshot(db);
    if (config.baseFingerprint !== live.baseFingerprint) {
      throw new BadRequestException('Ticket classification changed since this draft began. Review the current types and start a new draft.');
    }
    const liveTypes = new Map(live.types.map((row) => [row.id, row]));
    const liveSubtypes = new Map(live.types.flatMap((row) => row.subtypes.map((subtype) => [subtype.id, row.id] as const)));
    for (const type of config.types) {
      if (type.id && !liveTypes.has(type.id)) throw new BadRequestException('Draft contains an unknown ticket type');
      const original = type.id ? liveTypes.get(type.id)! : null;
      if (original && (original.departmentId !== type.departmentId || original.isGlobal !== type.isGlobal)) {
        throw new BadRequestException('Move a ticket type by creating a new one; existing ticket history keeps its classification');
      }
      for (const subtype of type.subtypes) {
        if (subtype.id && liveSubtypes.get(subtype.id) !== type.id) throw new BadRequestException('Draft contains a moved or unknown subtype');
      }
    }
    const departmentIds = [...new Set(config.types.map((row) => row.departmentId).filter((id): id is string => Boolean(id)))];
    if (departmentIds.length) {
      const count = await db.department.count({ where: { id: { in: departmentIds } } });
      if (count !== departmentIds.length) throw new BadRequestException('A ticket classification department no longer exists');
    }
    return live;
  }

  private async publishTicketClassification(draft: any, config: ClassificationConfig, effectiveFrom: Date, userId: string) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const live = await this.assertClassificationBaseline(config, tx);
        const existingTypeIds = new Set(config.types.map((row) => row.id).filter(Boolean));
        const existingSubtypeIds = new Set(config.types.flatMap((row) => row.subtypes.map((subtype) => subtype.id)).filter(Boolean));
        const removedSubtypes = live.types.flatMap((row) => row.subtypes).filter((row) => !existingSubtypeIds.has(row.id));
        const removedTypes = live.types.filter((row) => !existingTypeIds.has(row.id));
        for (const subtype of removedSubtypes) {
          if (await tx.ticket.count({ where: { taskSubtypeId: subtype.id } })) throw new BadRequestException(`Subtype ${subtype.name} is used by tickets and cannot be removed`);
        }
        for (const type of removedTypes) {
          if (await tx.ticket.count({ where: { OR: [{ taskTypeId: type.id }, { taskSubtype: { taskTypeId: type.id } }] } })) {
            throw new BadRequestException(`Type ${type.name} is used by tickets and cannot be removed`);
          }
        }
        for (const subtype of removedSubtypes) await tx.taskSubtype.delete({ where: { id: subtype.id! } });
        for (const type of removedTypes) await tx.taskType.delete({ where: { id: type.id! } });
        for (const type of config.types) {
          const saved = type.id
            ? await tx.taskType.update({ where: { id: type.id }, data: { name: type.name, order: type.order } })
            : await tx.taskType.create({ data: { name: type.name, order: type.order, departmentId: type.departmentId, isGlobal: type.isGlobal } });
          for (const subtype of type.subtypes) {
            if (subtype.id) await tx.taskSubtype.update({ where: { id: subtype.id }, data: { name: subtype.name, order: subtype.order } });
            else await tx.taskSubtype.create({ data: { taskTypeId: saved.id, name: subtype.name, order: subtype.order } });
          }
        }
        const changed = await tx.policyDocumentRevision.updateMany({ where: { id: draft.id, status: 'DRAFT' }, data: {
          status: 'PUBLISHED', effectiveFrom, publishedAt: new Date(), publishedById: userId,
        } });
        if (changed.count !== 1) throw new BadRequestException('This draft has already been published');
        return tx.policyDocumentRevision.findUniqueOrThrow({ where: { id: draft.id } });
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error: any) {
      if (error?.code === 'P2003') throw new BadRequestException('This classification is referenced by existing tickets and cannot be removed');
      if (error?.code === 'P2002') throw new BadRequestException('Duplicate ticket type or subtype name');
      if (error?.code === 'P2034') throw new BadRequestException('Ticket classification changed during publication. Refresh and try again.');
      throw error;
    }
  }

  async getForUser(userId: string) {
    const [acknowledgements, revisions] = await Promise.all([this.prisma.policyAcknowledgement.findMany({
      where: { userId },
      select: { policyKey: true, policyVersion: true, acknowledgedAt: true, viewedAt: true },
    }), this.activeRevisions()]);
    const acknowledgementByKey = new Map(acknowledgements.map((acknowledgement) => [`${acknowledgement.policyKey}:${acknowledgement.policyVersion}`, acknowledgement]));
    const revisionByKey = new Map(revisions.map((revision) => [revision.policyKey, revision]));

    const sections = POLICY_CENTER_CATALOG.map((section) => ({
      ...section,
      items: section.items.filter((policy) => policy.state !== 'REFERENCE').map((baseline) => {
        const revision = revisionByKey.get(baseline.key);
        const policy = revision ? { ...baseline, ...this.revisionFields(revision), state: 'PUBLISHED' as const } : baseline;
        const version = revision?.version ?? baseline.version ?? POLICY_CENTER_VERSION;
        // Source identifiers are provenance metadata, not employee-facing policy text.
        const { sourceIds, ...employeePolicy } = policy;
        return {
          ...employeePolicy,
          version,
          acknowledgement: policy.state === 'PUBLISHED'
            ? acknowledgementByKey.get(`${policy.key}:${version}`) ?? null
            : null,
        };
      }),
    }));
    const custom = revisions.filter((revision) => CUSTOM_COMPANY_KEY.test(revision.policyKey));
    if (custom.length) sections.push({
      key: 'additional-company-policies', code: '07', title: 'Additional company policies',
      description: 'Policies published by authorized company administrators.',
      items: custom.map((revision, index) => ({
        key: revision.policyKey, code: `07.${String(index + 1).padStart(2, '0')}`,
        ...this.revisionFields(revision), state: 'PUBLISHED' as const, domain: 'COMPANY' as const,
        version: revision.version,
        acknowledgement: acknowledgementByKey.get(`${revision.policyKey}:${revision.version}`) ?? null,
      })),
    });
    const publishable = sections.flatMap((section) => section.items).filter((policy) => policy.state === 'PUBLISHED');
    const acknowledged = publishable.filter((policy) => policy.acknowledgement?.acknowledgedAt).length;

    return {
      version: POLICY_CENTER_VERSION,
      sections,
      summary: {
        total: publishable.length,
        acknowledged,
        pending: publishable.length - acknowledged,
        awaitingPublication: sections.flatMap((section) => section.items).filter((policy) => policy.state === 'HOLD').length,
        linkedTopics: POLICY_CENTER_CATALOG.flatMap((section) => section.items).filter((policy) => policy.state === 'REFERENCE').length,
      },
    };
  }

  async acknowledge(userId: string, policyKey: string, policyVersion: unknown) {
    const revision = await this.currentRevision(policyKey);
    if (policyKey.startsWith('system-') || revision?.domain === 'SYSTEM') {
      throw new BadRequestException('System policies reflect current workspace configuration and do not require acknowledgement.');
    }
    const policy = findPolicyCatalogItem(policyKey);
    if (!policy && (!revision || revision.status !== 'PUBLISHED' || !CUSTOM_COMPANY_KEY.test(policyKey))) throw new NotFoundException('Policy section not found');
    const currentVersion = revision?.version ?? policy?.version ?? POLICY_CENTER_VERSION;
    if (policyVersion !== currentVersion) {
      throw new BadRequestException('This policy version is no longer current. Refresh the policy library and review the latest version.');
    }
    if (policy?.state !== 'PUBLISHED' && !revision) {
      throw new BadRequestException('This policy topic cannot be acknowledged separately. Review its primary policy or wait for publication.');
    }

    const acknowledgement = await this.prisma.policyAcknowledgement.upsert({
      where: { userId_policyKey_policyVersion: { userId, policyKey, policyVersion: currentVersion } },
      create: { userId, policyKey, policyVersion: currentVersion, acknowledgedAt: new Date() },
      // A repeated click is idempotent: the first acknowledgement date is evidence.
      update: { viewedAt: new Date() },
      select: { policyKey: true, policyVersion: true, acknowledgedAt: true, viewedAt: true },
    });

    await this.eventLogger.log({
      actorId: userId,
      entityType: 'POLICY_ACKNOWLEDGEMENT',
      entityId: acknowledgement.policyKey,
      action: 'POLICY_ACKNOWLEDGED',
      metadata: { policyVersion: acknowledgement.policyVersion },
    });

    return { acknowledgement };
  }

  private revisionFields(revision: any) {
    const content = revision.content as any;
    return {
      title: revision.title, summary: revision.summary, guidance: revision.guidance, owner: revision.owner,
      rules: content.rules ?? [], process: content.process ?? [], examples: content.examples ?? [],
      documentSections: content.documentSections, body: content.body,
    };
  }

  private async activeRevisions() {
    const rows = await this.prisma.policyDocumentRevision.findMany({
      where: { domain: 'COMPANY', status: { in: ['PUBLISHED', 'ARCHIVED'] }, effectiveFrom: { lte: companyEffectiveDate() } },
      orderBy: [{ effectiveFrom: 'desc' }, { version: 'desc' }],
    });
    const seen = new Set<string>();
    return rows.filter((row) => { if (seen.has(row.policyKey)) return false; seen.add(row.policyKey); return row.status === 'PUBLISHED'; });
  }

  private async currentRevision(key: string) {
    return this.prisma.policyDocumentRevision.findFirst({
      where: { policyKey: key, status: { in: ['PUBLISHED', 'ARCHIVED'] }, effectiveFrom: { lte: companyEffectiveDate() } },
      orderBy: [{ effectiveFrom: 'desc' }, { version: 'desc' }],
    });
  }

  async getAdministration(user: any) {
    if (!canEdit(user, 'COMPANY')) throw new ForbiddenException('Policy administration requires HR or administrator access');
    const canEditSystem = canEdit(user, 'SYSTEM');
    const [revisions, systemRevisions] = await Promise.all([
      this.prisma.policyDocumentRevision.findMany({ where: { domain: 'COMPANY' }, orderBy: { version: 'desc' } }),
      canEditSystem ? this.prisma.policyDocumentRevision.findMany({ where: { domain: 'SYSTEM' }, orderBy: { version: 'desc' } }) : Promise.resolve([]),
    ]);
    const latest = new Map<string, any>();
    const drafts = new Map<string, any>();
    for (const row of revisions) {
      if (row.status === 'DRAFT' && !drafts.has(row.policyKey)) drafts.set(row.policyKey, row);
      if (row.status === 'PUBLISHED' && !latest.has(row.policyKey)) latest.set(row.policyKey, row);
    }
    const company = POLICY_CENTER_CATALOG.flatMap((section) => section.items)
      .filter((policy) => policy.state !== 'REFERENCE')
      .map(({ sourceIds, ...policy }) => ({
        ...policy, version: policy.version ?? 1,
        published: latest.get(policy.key) ? this.adminRevision(latest.get(policy.key)) : null,
        draft: drafts.get(policy.key) ? this.adminRevision(drafts.get(policy.key)) : null,
        history: revisions.filter((row) => row.policyKey === policy.key && row.status === 'PUBLISHED').slice(0, 10).map((row) => this.adminRevision(row)),
      }));
    const customKeys = [...new Set(revisions.map((row) => row.policyKey).filter((key) => CUSTOM_COMPANY_KEY.test(key)))];
    for (const key of customKeys) {
      const rows = revisions.filter((row) => row.policyKey === key);
      const published = rows.find((row) => row.status === 'PUBLISHED');
      const draft = rows.find((row) => row.status === 'DRAFT');
      const archived = (rows.find((row) => row.status === 'ARCHIVED')?.version ?? 0) > (published?.version ?? 0);
      const display = draft ?? published ?? rows[0];
      company.push({ key, code: 'Custom', title: display.title, summary: display.summary, guidance: display.guidance,
        owner: display.owner, state: archived ? 'HOLD' : 'PUBLISHED', domain: 'COMPANY', rules: [], process: [], examples: [],
        version: display.version, custom: true, archived,
        published: published ? this.adminRevision(published) : null,
        draft: draft ? this.adminRevision(draft) : null,
        history: rows.filter((row) => row.status === 'PUBLISHED').slice(0, 10).map((row) => this.adminRevision(row)),
      } as any);
    }
    const system = canEditSystem ? await Promise.all(SYSTEM_POLICIES.map(async (policy) => {
      const versions = systemRevisions.filter((row) => row.policyKey === policy.key);
      const draft = versions.find((row) => row.status === 'DRAFT');
      const published = versions.filter((row) => row.status === 'PUBLISHED' && row.effectiveFrom && row.effectiveFrom <= companyEffectiveDate())
        .sort((a, b) => b.effectiveFrom!.getTime() - a.effectiveFrom!.getTime() || b.version - a.version)[0];
      const scheduled = versions.filter((row) => row.status === 'PUBLISHED' && row.effectiveFrom && row.effectiveFrom > companyEffectiveDate())
        .sort((a, b) => a.effectiveFrom!.getTime() - b.effectiveFrom!.getTime() || a.version - b.version)[0];
      const currentConfig = policy.key === 'system-leave' ? { quotas: await this.settings.getLeaveQuotas(), workingDays: (await this.settings.get('leave_policy')).workingDays ?? 'Mon–Sat' }
        : policy.key === 'system-work-schedule' ? await this.settings.getWorkdayPolicy()
          : policy.key === 'system-service-levels' ? { execution: await this.settings.getSlaHours(), review: await this.settings.getReviewSlaHours() }
            : await this.ticketClassificationSnapshot();
      const leaveAuthorityEnabled = policy.key === 'system-leave' ? (await this.settings.getActiveLeavePolicies()).leaveAuthorityEnabled : false;
      return { key: policy.key, title: policy.title, summary: policy.summary, currentConfig, leaveAuthorityEnabled,
        published: published ? this.adminRevision(published) : null,
        scheduled: scheduled ? this.adminRevision(scheduled) : null,
        draft: draft ? this.adminRevision(draft) : null,
        history: versions.filter((row) => row.status === 'PUBLISHED').slice(0, 10).map((row) => this.adminRevision(row)) };
    })) : [];
    return { company, system, canEditCompany: true, canEditSystem };
  }

  private adminRevision(row: any) {
    return { id: row.id, key: row.policyKey, domain: row.domain, version: row.version,
      status: row.status, title: row.title, summary: row.summary, guidance: row.guidance,
      owner: row.owner, content: row.content, effectiveFrom: row.effectiveFrom, createdAt: row.createdAt,
      publishedAt: row.publishedAt, publishedById: row.publishedById };
  }

  private assertSystemAdmin(user: any) {
    if (!canEdit(user, 'SYSTEM')) throw new ForbiddenException('System policies require Super Admin access');
  }

  async getLeaveAuthorityAdministration(user: any) {
    this.assertSystemAdmin(user);
    const versions = await this.policyVersions.listVersions('LEAVE_POLICY');
    return { versions: versions.map((row: any) => ({
      id: row.id, policyKey: row.policyKey, version: row.version, status: row.status,
      name: row.name, financialYear: row.financialYear, effectiveFrom: row.effectiveFrom,
      totalPaidLeaves: row.totalPaidLeaves, casualLeaveAllocation: row.casualLeaveAllocation,
      sickLeaveAllocation: row.sickLeaveAllocation, standardLeaveMinimumNoticeDays: row.standardLeaveMinimumNoticeDays,
      compOffExpiryDays: row.compOffExpiryDays, createdById: row.createdById, approvedById: row.approvedById,
      lwpAfterBalanceExhausted: row.lwpAfterBalanceExhausted,
      approvedLeavePriorityOverAbsent: row.approvedLeavePriorityOverAbsent,
      weeklyOffExcluded: row.weeklyOffExcluded, holidaysExcluded: row.holidaysExcluded,
      firstHalfInEarliest: row.firstHalfInEarliest, firstHalfInLatest: row.firstHalfInLatest,
      firstHalfRequiredPresenceMinutes: row.firstHalfRequiredPresenceMinutes,
      secondHalfInEarliest: row.secondHalfInEarliest, secondHalfInLatest: row.secondHalfInLatest,
      secondHalfOutTime: row.secondHalfOutTime,
    })) };
  }

  async createLeaveAuthorityDraft(user: any, previousId: string, input: any) {
    this.assertSystemAdmin(user);
    const versions = await this.policyVersions.listVersions('LEAVE_POLICY');
    const previous = versions.find((row: any) => row.id === previousId);
    if (!previous || !['ACTIVE', 'SCHEDULED'].includes(previous.status)) throw new BadRequestException('Choose an active leave policy version');
    if (versions.some((row: any) => row.policyKey === previous.policyKey && ['DRAFT', 'APPROVED'].includes(row.status))) {
      throw new BadRequestException('Finish the existing draft in this leave policy series first');
    }
    const data = leaveVersionFields(input?.values);
    const effectiveFrom = futurePolicyDate(input?.effectiveFrom);
    const created = await this.policyVersions.createNextVersion('LEAVE_POLICY', previousId, data, { userId: user.id ?? user.sub, role: 'SUPER_ADMIN' }, effectiveFrom);
    await this.eventLogger.log({ actorId: user.id ?? user.sub, entityType: 'LEAVE_POLICY', entityId: created.id, action: 'LEAVE_POLICY_DRAFT_CREATED', metadata: { version: created.version, policyKey: created.policyKey } });
    return created;
  }

  async updateLeaveAuthorityDraft(user: any, id: string, input: any) {
    this.assertSystemAdmin(user);
    const values = leaveVersionFields(input?.values);
    let updated: any;
    try { updated = await this.policyVersions.updateDraft('LEAVE_POLICY', id, { ...values, effectiveFrom: futurePolicyDate(input?.effectiveFrom) }); }
    catch (error: any) { if (error instanceof PolicyImmutableError) throw new BadRequestException(error.message); throw error; }
    await this.eventLogger.log({ actorId: user.id ?? user.sub, entityType: 'LEAVE_POLICY', entityId: id, action: 'LEAVE_POLICY_DRAFT_UPDATED', metadata: { version: updated.version } });
    return updated;
  }

  async approveLeaveAuthorityDraft(user: any, id: string) {
    this.assertSystemAdmin(user);
    try {
      const approved = await this.policyVersions.approve('LEAVE_POLICY', id, { userId: user.id ?? user.sub, role: 'SUPER_ADMIN' });
      await this.eventLogger.log({ actorId: user.id ?? user.sub, entityType: 'LEAVE_POLICY', entityId: id, action: 'LEAVE_POLICY_APPROVED', metadata: { version: approved.version } });
      return approved;
    } catch (error: any) { if (error instanceof PolicyTransitionError) throw new BadRequestException(error.message); throw error; }
  }

  async activateLeaveAuthorityDraft(user: any, id: string) {
    this.assertSystemAdmin(user);
    try {
      const activated = await this.policyVersions.activate('LEAVE_POLICY', id, { userId: user.id ?? user.sub, role: 'SUPER_ADMIN' });
      await this.eventLogger.log({ actorId: user.id ?? user.sub, entityType: 'LEAVE_POLICY', entityId: id, action: 'LEAVE_POLICY_ACTIVATED', metadata: { version: activated.version, status: activated.status } });
      return activated;
    } catch (error: any) {
      if (error instanceof PolicyTransitionError || error instanceof PolicySelfApprovalError || error instanceof PolicyAuthorizationError) throw new BadRequestException(error.message);
      throw error;
    }
  }

  async saveDraft(user: any, key: string, input: any) {
    const domain = assertDomain(input?.domain);
    if (!canEdit(user, domain)) throw new ForbiddenException('You cannot edit this policy domain');
    const baseline = findPolicyCatalogItem(key);
    if (domain === 'COMPANY' && (!baseline && !CUSTOM_COMPANY_KEY.test(key) || baseline?.state === 'REFERENCE')) throw new BadRequestException('Edit the primary company policy instead');
    if (domain === 'SYSTEM' && !RULE_KEYS.has(key)) throw new BadRequestException('Unknown system policy');
    if (domain === 'SYSTEM' && key === 'system-leave' && (await this.settings.getActiveLeavePolicies()).leaveAuthorityEnabled) {
      throw new BadRequestException('Versioned leave authority is active. Edit its governed leave policy version.');
    }
    const title = cleanText(input?.title, 'Title', 200);
    const summary = cleanText(input?.summary, 'Summary', 1000);
    const guidance = cleanText(input?.guidance, 'Guidance', 3000);
    const owner = cleanText(input?.owner, 'Owner', 200);
    const content = domain === 'SYSTEM'
      ? { body: cleanText(input?.content?.body, 'Rule explanation', 20000), config: validateSystemConfig(key, input?.content?.config) }
      : cleanContent(input?.content);
    if (domain === 'SYSTEM' && key === 'system-ticket-types') {
      await this.assertClassificationBaseline(content.config as ClassificationConfig);
    }
    const existing = await this.prisma.policyDocumentRevision.findFirst({ where: { policyKey: key, status: 'DRAFT' }, orderBy: { version: 'desc' } });
    if (existing) {
      if (existing.domain !== domain) throw new BadRequestException('Policy domain cannot change');
      return this.adminRevision(await this.prisma.policyDocumentRevision.update({
        where: { id: existing.id }, data: { title, summary, guidance, owner, content },
      }));
    }
    const latest = await this.prisma.policyDocumentRevision.findFirst({ where: { policyKey: key }, orderBy: { version: 'desc' } });
    const version = domain === 'SYSTEM' || CUSTOM_COMPANY_KEY.test(key) ? (latest?.version ?? 0) + 1
      : Math.max(latest?.version ?? 0, baseline?.version ?? 0, POLICY_CENTER_VERSION) + 1;
    return this.adminRevision(await this.prisma.policyDocumentRevision.create({ data: {
      policyKey: key, domain, version, title, summary, guidance, owner, content, createdById: user.id ?? user.sub,
    } }));
  }

  async publishDraft(user: any, key: string, input: any) {
    const draft = await this.prisma.policyDocumentRevision.findFirst({ where: { policyKey: key, status: 'DRAFT' }, orderBy: { version: 'desc' } });
    if (!draft) throw new NotFoundException('Draft policy not found');
    if (!canEdit(user, assertDomain(draft.domain))) throw new ForbiddenException('You cannot publish this policy domain');
    if (draft.domain === 'SYSTEM') {
      if (!RULE_KEYS.has(key)) throw new BadRequestException('Unknown system policy');
      validateSystemConfig(key, (draft.content as any)?.config);
      if (key === 'system-leave' && (await this.settings.getActiveLeavePolicies()).leaveAuthorityEnabled) {
        throw new BadRequestException('Versioned leave authority is active. Edit its governed leave policy version instead of legacy quotas.');
      }
    }
    if (findPolicyCatalogItem(key)?.state === 'HOLD') {
      throw new BadRequestException('This policy requires separate formal authorization before publication');
    }
    if (CUSTOM_COMPANY_KEY.test(key) && (draft.title === 'New company policy' ||
      (draft.content as any)?.rules?.includes('Replace this with the approved rule.'))) {
      throw new BadRequestException('Replace the new policy template before publishing');
    }
    const date = String(input?.effectiveFrom ?? '');
    const effectiveFrom = new Date(`${date}T00:00:00.000Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(effectiveFrom.getTime()) || effectiveFrom.toISOString().slice(0, 10) !== date) {
      throw new BadRequestException('A valid effective date is required');
    }
    if (effectiveFrom < companyEffectiveDate()) throw new BadRequestException('Policy versions cannot take effect in the past');
    if (draft.domain === 'SYSTEM' && key === 'system-ticket-types' && effectiveFrom.getTime() !== companyEffectiveDate().getTime()) {
      throw new BadRequestException('Ticket classification must be published for today because ticket creation uses live type IDs');
    }
    if (draft.domain === 'SYSTEM' && key === 'system-ticket-types') {
      const published = await this.publishTicketClassification(draft, classificationConfig((draft.content as any).config), effectiveFrom, user.id ?? user.sub);
      await this.eventLogger.log({ actorId: user.id ?? user.sub, entityType: 'POLICY_DOCUMENT', entityId: key,
        action: 'POLICY_PUBLISHED', metadata: { domain: draft.domain, version: draft.version, effectiveFrom: date } });
      return this.adminRevision(published);
    }
    const changed = await this.prisma.policyDocumentRevision.updateMany({ where: { id: draft.id, status: 'DRAFT' }, data: {
      status: 'PUBLISHED', effectiveFrom, publishedAt: new Date(), publishedById: user.id ?? user.sub,
    } });
    if (changed.count !== 1) throw new BadRequestException('This draft has already been published');
    const published = await this.prisma.policyDocumentRevision.findUniqueOrThrow({ where: { id: draft.id } });
    await this.eventLogger.log({ actorId: user.id ?? user.sub, entityType: 'POLICY_DOCUMENT', entityId: key,
      action: 'POLICY_PUBLISHED', metadata: { domain: draft.domain, version: draft.version, effectiveFrom: date } });
    return this.adminRevision(published);
  }

  async archiveCompanyPolicy(user: any, key: string) {
    if (!canEdit(user, 'COMPANY')) throw new ForbiddenException('You cannot archive company policies');
    if (!CUSTOM_COMPANY_KEY.test(key)) throw new BadRequestException('Supplied company policies cannot be archived');
    const active = await this.currentRevision(key);
    if (!active || active.status !== 'PUBLISHED') throw new BadRequestException('This policy is not currently published');
    const pending = await this.prisma.policyDocumentRevision.findFirst({ where: { policyKey: key, status: 'DRAFT' } });
    if (pending) throw new BadRequestException('Publish or remove the draft before archiving');
    const latest = await this.prisma.policyDocumentRevision.findFirst({ where: { policyKey: key }, orderBy: { version: 'desc' } });
    if (latest?.status === 'PUBLISHED' && latest.effectiveFrom && latest.effectiveFrom > companyEffectiveDate()) {
      throw new BadRequestException('A future version is scheduled; resolve it before archiving');
    }
    const archived = await this.prisma.policyDocumentRevision.create({ data: {
      policyKey: key, domain: 'COMPANY', version: (latest?.version ?? 0) + 1, status: 'ARCHIVED',
      title: active.title, summary: active.summary, guidance: active.guidance, owner: active.owner,
      content: active.content as any, effectiveFrom: companyEffectiveDate(),
      createdById: user.id ?? user.sub, publishedById: user.id ?? user.sub, publishedAt: new Date(),
    } });
    await this.eventLogger.log({ actorId: user.id ?? user.sub, entityType: 'POLICY_DOCUMENT', entityId: key,
      action: 'POLICY_ARCHIVED', metadata: { domain: 'COMPANY', version: archived.version } });
    return this.adminRevision(archived);
  }

  async discardCompanyDraft(user: any, key: string) {
    if (key === 'system-ticket-types') {
      this.assertSystemAdmin(user);
      const draft = await this.prisma.policyDocumentRevision.findFirst({ where: { policyKey: key, domain: 'SYSTEM', status: 'DRAFT' } });
      if (!draft) throw new NotFoundException('Draft policy not found');
      await this.prisma.policyDocumentRevision.delete({ where: { id: draft.id } });
      await this.eventLogger.log({ actorId: user.id ?? user.sub, entityType: 'POLICY_DOCUMENT', entityId: key,
        action: 'POLICY_DRAFT_DISCARDED', metadata: { domain: 'SYSTEM', version: draft.version } });
      return { discarded: true };
    }
    if (!canEdit(user, 'COMPANY')) throw new ForbiddenException('You cannot discard company policy drafts');
    if (!CUSTOM_COMPANY_KEY.test(key)) throw new BadRequestException('Only additional policy drafts can be discarded here');
    const draft = await this.prisma.policyDocumentRevision.findFirst({ where: { policyKey: key, domain: 'COMPANY', status: 'DRAFT' } });
    if (!draft) throw new NotFoundException('Draft policy not found');
    await this.prisma.policyDocumentRevision.delete({ where: { id: draft.id } });
    await this.eventLogger.log({ actorId: user.id ?? user.sub, entityType: 'POLICY_DOCUMENT', entityId: key,
      action: 'POLICY_DRAFT_DISCARDED', metadata: { domain: 'COMPANY', version: draft.version } });
    return { discarded: true };
  }
}
