/**
 * LOCAL-CLONE-ONLY importer for the verified legacy Sales CRM snapshot.
 *
 * Dry-run is the default. --apply is accepted only for the exact approved local
 * clone. --rehearsal is accepted only for the isolated temporary PostgreSQL
 * database used to prove the import before touching the clone.
 *
 * This intentionally imports business records needed by the unified dashboard
 * and excludes users, roles, permissions, configuration, company profile,
 * sessions, reset tokens, notifications, audit logs, domain events, import/
 * export history, backups and legacy workflow queues.
 */
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { Prisma, PrismaClient } from '@prisma/client';
import { loadManifest, readTableRows, verifyTableFile } from './snapshot-reader';
import type { CandidateMapDocument, JsonObject, SnapshotTableManifest } from './contracts';

const APPROVED_SNAPSHOT = '716906c19423ec7a119a61535e9aa65562cffbe3681d3cf2d8f485fbf9a820f1';
const CHUNK = 500;
const TABLES = [
  'client_master', 'leads', 'lead_phones', 'lead_activities', 'followups',
  'lead_notes', 'requirements', 'requirement_activities', 'requirement_notes',
] as const;

interface Args { snapshot: string; candidates: string; operatorEmail: string; apply: boolean; rehearsal: boolean }

function parseArgs(argv: string[]): Args {
  const args: Partial<Args> = { apply: false, rehearsal: false };
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    if (flag === '--apply') args.apply = true;
    else if (flag === '--rehearsal') args.rehearsal = true;
    else if (flag === '--snapshot') args.snapshot = argv[++i];
    else if (flag === '--candidates') args.candidates = argv[++i];
    else if (flag === '--operator-email') args.operatorEmail = argv[++i];
    else throw new Error(`Unknown argument: ${flag}`);
  }
  if (!args.snapshot || !args.candidates || !args.operatorEmail) {
    throw new Error('Required: --snapshot <dir> --candidates <file> --operator-email <email> [--apply] [--rehearsal]');
  }
  return args as Args;
}

function assertTarget(urlValue: string, rehearsal: boolean): void {
  const url = new URL(urlValue);
  if (!['127.0.0.1', 'localhost'].includes(url.hostname)) throw new Error('Refusing non-loopback database target');
  const port = Number(url.port || 5432);
  const database = url.pathname.replace(/^\//, '');
  if (rehearsal) {
    if (port !== 55432 || database !== 'apex_target_rehearsal') throw new Error('Invalid rehearsal database target');
  } else if (port !== 5433 || database !== 'apex_os_render_clone_20260928') {
    throw new Error('Refusing database other than the approved local Apex clone');
  }
}

function candidateDocument(path: string, snapshotSha256: string): CandidateMapDocument {
  const value = JSON.parse(readFileSync(path, 'utf8')) as CandidateMapDocument;
  if (value.format !== 'apex-sales-crm-map-candidates' || value.version !== 1) throw new Error('Unsupported candidate-map document');
  if (value.snapshotSha256 !== snapshotSha256) throw new Error('Candidate maps do not belong to this snapshot');
  if (value.users.some((row) => row.matchMethod !== 'EMAIL' || !row.candidateApexUserId)) throw new Error('Every legacy user must have one exact email match');
  if (value.users.length !== 12) throw new Error(`Expected 12 mapped users, received ${value.users.length}`);
  if (value.departments.some((row) => row.matchMethod === 'AMBIGUOUS')) throw new Error('Ambiguous department mapping');
  if (value.teams.length !== 0) throw new Error('This source snapshot is expected to contain no teams');
  return value;
}

function date(value: unknown): Date | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = new Date(String(value));
  if (Number.isNaN(parsed.valueOf())) throw new Error('Invalid date in verified snapshot');
  return parsed;
}

function dateRequired(value: unknown): Date {
  const parsed = date(value);
  if (!parsed) throw new Error('Required date missing in verified snapshot');
  return parsed;
}

function day(value: unknown): Date | null {
  if (!value) return null;
  return date(`${String(value).slice(0, 10)}T00:00:00.000Z`);
}

function numberOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) throw new Error('Invalid number in verified snapshot');
  return parsed;
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.map(String) : [];
}

function indiaParts(value: unknown): { followupDate: string; followupTime: string } {
  const due = dateRequired(value);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(due);
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? '';
  return { followupDate: `${get('year')}-${get('month')}-${get('day')}`, followupTime: `${get('hour')}:${get('minute')}` };
}

async function rows(root: string, manifest: SnapshotTableManifest): Promise<JsonObject[]> {
  await verifyTableFile(root, manifest);
  const values: JsonObject[] = [];
  for await (const row of readTableRows(root, manifest)) values.push(row);
  return values;
}

// The callback parameter name is required by TypeScript's function type but is not a runtime binding.
// eslint-disable-next-line no-unused-vars
async function createChunks<T>(values: T[], create: (chunk: T[]) => Promise<unknown>): Promise<void> {
  for (let i = 0; i < values.length; i += CHUNK) await create(values.slice(i, i + CHUNK));
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const datasourceUrl = process.env.DATABASE_URL ?? '';
  if (!datasourceUrl) throw new Error('DATABASE_URL is required');
  assertTarget(datasourceUrl, args.rehearsal);

  const snapshotRoot = resolve(args.snapshot);
  const manifest = loadManifest(snapshotRoot);
  if (manifest.snapshotSha256 !== APPROVED_SNAPSHOT) throw new Error('Snapshot fingerprint is not approved for this importer');
  const candidates = candidateDocument(resolve(args.candidates), manifest.snapshotSha256);
  const table = new Map(manifest.tables.map((entry) => [entry.name, entry]));
  for (const name of TABLES) if (!table.has(name)) throw new Error(`Snapshot is missing ${name}`);
  const source = Object.fromEntries(await Promise.all(TABLES.map(async (name) => [name, await rows(snapshotRoot, table.get(name)!)]))) as Record<typeof TABLES[number], JsonObject[]>;

  const prisma = new PrismaClient();
  try {
    const operator = await prisma.user.findUnique({ where: { email: args.operatorEmail.toLowerCase() }, select: { id: true } });
    if (!operator) throw new Error('Operator email does not resolve to an Apex user');
    const userMap = new Map(candidates.users.map((row) => [row.legacyUserId, row.candidateApexUserId!]));
    const departmentMap = new Map(candidates.departments.map((row) => [row.legacyDepartmentId, row.candidateApexDepartmentId]));
    const targetUsers = await prisma.user.findMany({ where: { id: { in: [...userMap.values()] } }, select: { id: true, departmentId: true } });
    if (targetUsers.length !== userMap.size) throw new Error('A mapped target user no longer exists');
    const userDepartment = new Map(targetUsers.map((row) => [row.id, row.departmentId]));
    const mapUser = (value: unknown) => value ? userMap.get(String(value)) ?? null : null;
    const mapDepartment = (value: unknown, actorId?: string | null) => value ? departmentMap.get(String(value)) ?? userDepartment.get(actorId ?? '') ?? null : userDepartment.get(actorId ?? '') ?? null;

    const sourceIds = Object.fromEntries(TABLES.map((name) => [name, source[name].map((row) => String(row.id))])) as Record<typeof TABLES[number], string[]>;
    const conflicts = {
      clients: await prisma.salesCrmClient.count({ where: { OR: [{ id: { in: sourceIds.client_master } }, { legacyId: { in: sourceIds.client_master } }] } }),
      leads: await prisma.lead.count({ where: { OR: [{ id: { in: sourceIds.leads } }, { legacyId: { in: sourceIds.leads } }] } }),
      phones: await prisma.salesCrmLeadPhone.count({ where: { OR: [{ id: { in: sourceIds.lead_phones } }, { legacyId: { in: sourceIds.lead_phones } }] } }),
      activities: await prisma.leadActivity.count({ where: { OR: [{ id: { in: sourceIds.lead_activities } }, { legacyId: { in: sourceIds.lead_activities } }] } }),
      followups: await prisma.followUp.count({ where: { OR: [{ id: { in: sourceIds.followups } }, { legacyId: { in: sourceIds.followups } }] } }),
      notes: await prisma.salesCrmLeadNote.count({ where: { OR: [{ id: { in: sourceIds.lead_notes } }, { legacyId: { in: sourceIds.lead_notes } }] } }),
      requirements: await prisma.requirement.count({ where: { OR: [{ id: { in: sourceIds.requirements } }, { legacyId: { in: sourceIds.requirements } }] } }),
      requirementActivities: await prisma.salesCrmRequirementActivity.count({ where: { OR: [{ id: { in: sourceIds.requirement_activities } }, { legacyId: { in: sourceIds.requirement_activities } }] } }),
      requirementNotes: await prisma.salesCrmRequirementNote.count({ where: { OR: [{ id: { in: sourceIds.requirement_notes } }, { legacyId: { in: sourceIds.requirement_notes } }] } }),
    };
    if (Object.values(conflicts).some(Boolean)) throw new Error(`Existing legacy/id conflicts: ${JSON.stringify(conflicts)}`);

    const counts = Object.fromEntries(TABLES.map((name) => [name, source[name].length]));
    process.stdout.write(`${JSON.stringify({ mode: args.apply ? 'APPLY' : 'DRY_RUN', target: args.rehearsal ? 'ISOLATED_REHEARSAL' : 'LOCAL_CLONE', snapshotSha256: manifest.snapshotSha256, mappedUsers: userMap.size, counts, conflicts, excluded: ['users','roles','permissions','configuration','company_profile','sessions','reset_tokens','notifications','audit_logs','domain_events','import_export_history','backups','ownership_workflow'] })}\n`);
    if (!args.apply) return;

    const batchId = await prisma.$transaction(async (tx) => {
      const batch = await tx.salesCrmMigrationBatch.create({ data: {
        mode: 'APPLY', status: 'RUNNING', sourceSnapshotLabel: manifest.label,
        sourceManifest: manifest as unknown as Prisma.InputJsonValue, operatorId: operator.id, counts,
        checksums: { snapshotSha256: manifest.snapshotSha256, archiveSha256: 'b9bd1383a837296cf90f651d2d23f0226e3f0d90b7442b2c969934b426377159' },
      } });

      const clients = source.client_master.map((row) => ({
        id: String(row.id), legacyId: String(row.id), migrationBatchId: batch.id,
        companyName: String(row.company_name), normalizedCompanyName: String(row.normalized_company_name),
        industry: row.industry as string | null, city: row.city as string | null, country: row.country as string | null,
        gst: row.gst as string | null, status: String(row.status ?? 'Active'), data: (row.data ?? {}) as Prisma.InputJsonValue,
        ownerId: mapUser(row.owner_id), legacyOwnerId: mapUser(row.owner_id) ? null : row.owner_id as string | null,
        archivedAt: date(row.archived_at), createdAt: dateRequired(row.created_at), updatedAt: dateRequired(row.updated_at),
        classification: row.classification as string | null, clientCode: row.client_code as string | null,
        empanelledAt: day(row.empanelled_at), logisticsValue: row.logistics_value as string | null,
        operatingLocations: strings(row.operating_locations), paymentTerms: row.payment_terms as string | null, website: row.website as string | null,
      }));
      await createChunks(clients, (data) => tx.salesCrmClient.createMany({ data }));

      const leads = source.leads.map((row) => {
        const ownerId = mapUser(row.owner_id); const createdById = mapUser(row.created_by_id);
        return {
          id: String(row.id), legacyId: String(row.id), migrationBatchId: batch.id, ownerId,
          departmentId: ownerId ? userDepartment.get(ownerId) ?? null : null,
          createdById, legacyOwnerId: ownerId ? null : row.owner_id as string | null,
          legacyCreatedById: createdById ? null : row.created_by_id as string | null,
          companyId: row.company_id as string | null, company: String(row.company ?? ''), poc: String(row.poc ?? ''),
          email: String(row.email ?? ''), phone: row.phone as string | null, alternatePhone: row.alternate_phone as string | null,
          designation: row.designation as string | null, location: row.location as string | null, linkedin: row.linkedin as string | null,
          website: row.website as string | null, leadStage: String(row.stage ?? 'Created'), leadSource: row.source as string | null,
          priority: String(row.priority ?? 'Medium'), headquarters: row.headquarters as string | null, department: row.department as string | null,
          companySize: row.company_size as string | null, industry: row.industry as string | null, serviceInterest: row.service_interest as string | null,
          score: numberOrNull(row.lead_score), age: numberOrNull(row.age), tags: (row.tags ?? null) as Prisma.InputJsonValue | null,
          customFields: (row.custom_fields ?? null) as Prisma.InputJsonValue | null, initialNotes: row.initial_notes as string | null,
          lastActivityDate: date(row.last_activity_at), createdAt: dateRequired(row.created_at), updatedAt: dateRequired(row.updated_at),
          entryType: String(row.entry_type ?? 'STANDARD'), technologies: strings(row.technologies), groupOwner: row.group_owner as string | null,
          gender: row.gender as string | null, customerSegment: row.customer_segment as string | null, partnerName: row.partner_name as string | null,
          qualificationResult: row.qualification_result as string | null, branch: row.branch as string | null,
          incomeRange: row.income_range as string | null, nextFollowUpAt: date(row.next_follow_up_at), deletedAt: date(row.deleted_at), tagsNext: strings(row.tags),
        };
      });
      await createChunks(leads, (data) => tx.lead.createMany({ data }));

      await createChunks(source.lead_phones.map((row) => ({
        id: String(row.id), legacyId: String(row.id), migrationBatchId: batch.id, leadId: String(row.lead_id),
        type: String(row.type), normalizedPhone: String(row.normalized_phone), createdAt: dateRequired(row.created_at),
      })), (data) => tx.salesCrmLeadPhone.createMany({ data }));

      await createChunks(source.lead_activities.map((row) => {
        const createdById = mapUser(row.created_by_id);
        return {
          id: String(row.id), legacyId: String(row.id), migrationBatchId: batch.id, leadId: String(row.lead_id),
          activityType: String(row.activity_type), comment: row.comment as string | null, previousStage: row.previous_stage as string | null,
          newStage: row.new_stage as string | null, createdById, legacyCreatedById: createdById ? null : row.created_by_id as string | null,
          occurredAt: dateRequired(row.occurred_at), createdAt: dateRequired(row.created_at), stage: row.stage as string | null,
          message: row.message as string | null, stageDetails: (row.stage_details ?? null) as Prisma.InputJsonValue | null,
          actorDepartmentId: mapDepartment(row.actor_department_id, createdById), actorTeamId: null,
          containsSensitiveData: Boolean(row.contains_sensitive_data),
        };
      }), (data) => tx.leadActivity.createMany({ data }));

      await createChunks(source.followups.map((row) => {
        const createdById = mapUser(row.created_by_id); const due = indiaParts(row.due_at);
        return {
          id: String(row.id), legacyId: String(row.id), migrationBatchId: batch.id, leadId: String(row.lead_id),
          type: String(row.type), note: row.note as string | null, ...due, status: String(row.status ?? 'Pending'),
          createdById, legacyCreatedById: createdById ? null : row.created_by_id as string | null,
          createdAt: dateRequired(row.created_at), updatedAt: dateRequired(row.updated_at), dueAt: dateRequired(row.due_at),
          nextAction: row.next_action as string | null, completedAt: date(row.completed_at), creationRequestId: row.creation_request_id as string | null,
          assignedDepartmentId: mapDepartment(row.assigned_department_id, createdById), assignedTeamId: null,
        };
      }), (data) => tx.followUp.createMany({ data }));

      await createChunks(source.lead_notes.map((row) => {
        const createdById = mapUser(row.created_by_id);
        return { id: String(row.id), legacyId: String(row.id), migrationBatchId: batch.id, leadId: String(row.lead_id),
          body: String(row.body), createdById, legacyCreatedById: createdById ? null : row.created_by_id as string | null,
          createdAt: dateRequired(row.created_at), updatedAt: dateRequired(row.updated_at) };
      }), (data) => tx.salesCrmLeadNote.createMany({ data }));

      await createChunks(source.requirements.map((row) => {
        const ownerId = mapUser(row.owner_id); const createdById = mapUser(row.created_by_id);
        const transferredById = mapUser(row.transferred_by_id); const sourcingConfirmedById = mapUser(row.sourcing_confirmed_by_id);
        const sourcingLeadId = mapUser(row.sourcing_lead_id);
        return {
          id: String(row.id), legacyId: String(row.id), migrationBatchId: batch.id,
          leadId: row.lead_id as string | null, title: String(row.title), details: row.details as string | null,
          priority: String(row.priority ?? 'Medium'), status: String(row.status ?? 'Requirement Received'), timeline: row.timeline as string | null,
          ownerId, createdAt: dateRequired(row.created_at), updatedAt: dateRequired(row.updated_at), code: row.code as string | null,
          clientId: row.client_id as string | null, pocId: null, origin: String(row.origin ?? 'LEGACY') as never,
          creationRequestId: row.creation_request_id as string | null, category: row.category as string | null,
          technologyOrTopic: row.technology_or_topic as string | null, deliveryMode: row.delivery_mode as string | null,
          location: row.location as string | null, batchSize: numberOrNull(row.batch_size), commercialValue: row.commercial_value as string | null,
          requirementBudget: row.requirement_budget as string | null, trainerBudget: row.trainer_budget as string | null,
          sourcingState: String(row.sourcing_state ?? 'DRAFT_AWAITING_CONFIRMATION'), sourcingConfirmedAt: date(row.sourcing_confirmed_at),
          sourcingConfirmedById, sourcingLeadId, dataSource: row.data_source as string | null,
          trainingStartDate: day(row.training_start_date), trainingEndDate: day(row.training_end_date), numberOfBatches: numberOrNull(row.number_of_batches),
          costMode: row.cost_mode as string | null, costPerUnit: row.cost_per_unit as string | null, trainingDuration: row.training_duration as string | null,
          customTrainingCategory: row.custom_training_category as string | null, transferredAt: date(row.transferred_at), transferredById,
          transferIdempotencyKey: row.transfer_idempotency_key as string | null, createdById,
          legacyOwnerId: ownerId ? null : row.owner_id as string | null, legacyCreatedById: createdById ? null : row.created_by_id as string | null,
          legacyTransferredById: transferredById ? null : row.transferred_by_id as string | null,
          legacySourcingConfirmedById: sourcingConfirmedById ? null : row.sourcing_confirmed_by_id as string | null,
          legacySourcingLeadId: sourcingLeadId ? null : row.sourcing_lead_id as string | null,
        };
      }), (data) => tx.requirement.createMany({ data }));

      await createChunks(source.requirement_activities.map((row) => {
        const createdById = mapUser(row.created_by_id);
        return { id: String(row.id), legacyId: String(row.id), migrationBatchId: batch.id, requirementId: String(row.requirement_id),
          activityType: String(row.activity_type), comment: String(row.comment), metadata: (row.metadata ?? {}) as Prisma.InputJsonValue,
          createdById, legacyCreatedById: createdById ? null : row.created_by_id as string | null,
          occurredAt: dateRequired(row.occurred_at), createdAt: dateRequired(row.created_at) };
      }), (data) => tx.salesCrmRequirementActivity.createMany({ data }));

      await createChunks(source.requirement_notes.map((row) => {
        const createdById = mapUser(row.created_by_id);
        return { id: String(row.id), legacyId: String(row.id), migrationBatchId: batch.id, requirementId: String(row.requirement_id),
          body: String(row.body), category: row.category as string | null, isPinned: Boolean(row.is_pinned), visibility: String(row.visibility ?? 'OWNER'),
          createdById, legacyCreatedById: createdById ? null : row.created_by_id as string | null,
          createdAt: dateRequired(row.created_at), updatedAt: dateRequired(row.updated_at) };
      }), (data) => tx.salesCrmRequirementNote.createMany({ data }));

      await tx.salesCrmMigrationBatch.update({ where: { id: batch.id }, data: { status: 'COMPLETED', finishedAt: new Date() } });
      return batch.id;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, maxWait: 10_000, timeout: 30 * 60 * 1000 });
    process.stdout.write(`${JSON.stringify({ completed: true, batchId, counts })}\n`);
  } finally {
    await prisma.$disconnect();
  }
}

void main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.message : 'Local analytics import failed'}\n`);
  process.exitCode = 1;
});
