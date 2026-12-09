/**
 * Copies the Sales CRM business records from the local Apex OS database to the staging database (2026-12-02), so the team lead
 * and manager can test on staging with real data. Both sides use the same Apex OS Prisma schema; the only differences are the
 * ids of people, departments and teams, which are matched by email and name.
 *
 * - SOURCE_DATABASE_URL (default DATABASE_URL) must be a loopback database. It is only read.
 * - TARGET_DATABASE_URL is the staging database. A remote target needs
 *   SALES_CRM_COPY_REMOTE_WRITE_APPROVAL=approved-write:<that exact host>; the production database is refused whatever it says.
 *   A loopback target (for a rehearsal) needs no approval but must differ from the source.
 * - Dry run is the default: it prints counts, which people and departments match, and any id already on the target.
 *   --apply writes everything in one transaction, keeping the source ids, so a failure leaves the target untouched.
 *   --rollback deletes exactly the copied ids from the target, newest tables first.
 * - People on the source with no account on the target are refused unless --reassign-unmapped-to <email> names an active target
 *   user who takes their records. Nothing here prints a connection string, a password or a record's contents.
 */
import { Prisma, PrismaClient } from '@prisma/client';
import { hostOf, isLoopback, PRODUCTION_DATABASE_HOST_PREFIXES } from './sales-crm-membership-dry-run';

export const COPY_REMOTE_WRITE_APPROVAL_VARIABLE = 'SALES_CRM_COPY_REMOTE_WRITE_APPROVAL';

/** Parents before children. Anything that points at a model outside this list (and not at a person, department or team) is cleared. */
export const COPY_MODELS = [
  'SalesCrmMigrationBatch', 'SalesCrmClient', 'SalesCrmTrainer', 'Lead', 'SalesCrmLeadPhone', 'LeadActivity', 'FollowUp',
  'SalesCrmLeadNote', 'Requirement', 'SalesCrmRequirementActivity', 'SalesCrmRequirementNote', 'SalesCrmLeadOwnershipHistory',
  'SalesCrmLeadAccessGrant',
] as const;
const CHUNK = 500;

export interface CopyArgs { apply: boolean; rollback: boolean; reassignUnmappedTo?: string }

export function parseCopyArgs(argv: string[]): CopyArgs {
  const args: CopyArgs = { apply: false, rollback: false };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--apply') args.apply = true;
    else if (argv[i] === '--rollback') args.rollback = true;
    else if (argv[i] === '--reassign-unmapped-to' && argv[i + 1]) args.reassignUnmappedTo = argv[++i].toLowerCase();
    else throw new Error(`Unknown argument: ${argv[i]}`);
  }
  if (args.apply && args.rollback) throw new Error('--apply and --rollback cannot be combined');
  return args;
}

export function assertCopyTargets(sourceUrl: string, targetUrl: string, env: NodeJS.ProcessEnv = process.env): { target: string; local: boolean } {
  const source = hostOf(sourceUrl);
  const target = hostOf(targetUrl);
  if (!source || !target) throw new Error('SOURCE_DATABASE_URL and TARGET_DATABASE_URL must both be readable; refusing.');
  if (!isLoopback(source)) throw new Error('The source must be the local database (a loopback host).');
  if (PRODUCTION_DATABASE_HOST_PREFIXES.some((prefix) => target.startsWith(prefix))) throw new Error('The target is the production database; this tool refuses it.');
  if (isLoopback(target)) {
    if (new URL(sourceUrl).pathname === new URL(targetUrl).pathname && new URL(sourceUrl).port === new URL(targetUrl).port) {
      throw new Error('The target is the same database as the source.');
    }
    return { target, local: true };
  }
  if (env[COPY_REMOTE_WRITE_APPROVAL_VARIABLE] !== `approved-write:${target}`) {
    throw new Error(`A remote target needs ${COPY_REMOTE_WRITE_APPROVAL_VARIABLE}=approved-write:<that exact host>.`);
  }
  return { target, local: false };
}

type Kind = 'user' | 'department' | 'team' | 'copied' | 'clear';
export interface FieldPlan { name: string; kind: Kind | 'plain'; required: boolean }

/** How each column is carried over, worked out from the Prisma schema itself so a new column is never silently dropped. */
export function planModel(model: string, models: ReadonlyArray<Prisma.DMMF.Model> = Prisma.dmmf.datamodel.models): FieldPlan[] {
  const definition = models.find((entry) => entry.name === model);
  if (!definition) throw new Error(`Unknown model ${model}`);
  const copied = new Set<string>(COPY_MODELS);
  const foreign = new Map<string, Kind>();
  for (const field of definition.fields) {
    if (field.kind !== 'object' || !field.relationFromFields?.length) continue;
    const kind: Kind = field.type === 'User' ? 'user' : field.type === 'Department' ? 'department' : field.type === 'Team' ? 'team' : copied.has(field.type) ? 'copied' : 'clear';
    for (const column of field.relationFromFields) foreign.set(column, kind);
  }
  return definition.fields.filter((field) => field.kind === 'scalar' || field.kind === 'enum').map((field) => {
    let kind: FieldPlan['kind'] = foreign.get(field.name) ?? 'plain';
    // Department and team ids kept as plain strings (actor and assignee scopes) still name a department or team.
    if (kind === 'plain' && /(^d|D)epartmentId$/.test(field.name) && !/^legacy/.test(field.name)) kind = 'department';
    if (kind === 'plain' && /(^t|T)eamId$/.test(field.name) && !/^legacy/.test(field.name)) kind = 'team';
    if (kind === 'clear' && field.isRequired) throw new Error(`${model}.${field.name} points at records this tool does not copy`);
    return { name: field.name, kind, required: field.isRequired };
  });
}

const delegate = (client: PrismaClient, model: string) => (client as unknown as Record<string, {
  findMany: (args?: unknown) => Promise<Record<string, unknown>[]>;
  count: (args?: unknown) => Promise<number>;
  createMany: (args: unknown) => Promise<unknown>;
  deleteMany: (args: unknown) => Promise<{ count: number }>;
}>)[model.charAt(0).toLowerCase() + model.slice(1)];

export interface IdMaps { users: Map<string, string>; departments: Map<string, string>; teams: Map<string, string> }

export function mapRow(row: Record<string, unknown>, plan: FieldPlan[], maps: IdMaps): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const field of plan) {
    const value = row[field.name];
    if (value === null || value === undefined) { out[field.name] = value ?? null; continue; }
    const lookup = field.kind === 'user' ? maps.users : field.kind === 'department' ? maps.departments : field.kind === 'team' ? maps.teams : null;
    if (field.kind === 'clear') out[field.name] = null;
    else if (lookup) {
      const mapped = lookup.get(String(value)) ?? null;
      if (mapped === null && field.required) throw new Error(`A required ${field.kind} on ${field.name} has no match on the target`);
      out[field.name] = mapped;
    } else out[field.name] = value;
  }
  return out;
}

async function main(): Promise<void> {
  const args = parseCopyArgs(process.argv.slice(2));
  const sourceUrl = process.env.SOURCE_DATABASE_URL ?? process.env.DATABASE_URL ?? '';
  const targetUrl = process.env.TARGET_DATABASE_URL ?? '';
  const { local } = assertCopyTargets(sourceUrl, targetUrl);
  const source = new PrismaClient({ datasourceUrl: sourceUrl });
  const target = new PrismaClient({ datasourceUrl: targetUrl });
  try {
    const rows = new Map<string, Record<string, unknown>[]>();
    for (const model of COPY_MODELS) rows.set(model, await delegate(source, model).findMany({ orderBy: { id: 'asc' } }));
    const ids = (model: string) => rows.get(model)!.map((row) => String(row.id));

    if (args.rollback) {
      const deleted: Record<string, number> = {};
      await target.$transaction(async (tx) => {
        for (const model of [...COPY_MODELS].reverse()) {
          deleted[model] = (await delegate(tx as unknown as PrismaClient, model).deleteMany({ where: { id: { in: ids(model) } } })).count;
        }
      }, { maxWait: 10_000, timeout: 30 * 60 * 1000 });
      process.stdout.write(`${JSON.stringify({ mode: 'ROLLBACK', target: local ? 'LOOPBACK' : 'REMOTE', deleted })}\n`);
      return;
    }

    const plans = new Map(COPY_MODELS.map((model) => [model, planModel(model)]));
    const referenced = { user: new Set<string>(), department: new Set<string>(), team: new Set<string>() };
    for (const model of COPY_MODELS) for (const row of rows.get(model)!) for (const field of plans.get(model)!) {
      if ((field.kind === 'user' || field.kind === 'department' || field.kind === 'team') && row[field.name]) referenced[field.kind].add(String(row[field.name]));
    }
    const sourceUsers = await source.user.findMany({ where: { id: { in: [...referenced.user] } }, select: { id: true, email: true } });
    const targetUsers = await target.user.findMany({ where: { email: { in: sourceUsers.map((user) => user.email), mode: 'insensitive' } }, select: { id: true, email: true } });
    const targetByEmail = new Map(targetUsers.map((user) => [user.email.toLowerCase(), user.id]));
    let reassignTo: string | null = null;
    if (args.reassignUnmappedTo) {
      const user = await target.user.findFirst({ where: { email: { equals: args.reassignUnmappedTo, mode: 'insensitive' }, isActive: true }, select: { id: true } });
      if (!user) throw new Error('--reassign-unmapped-to does not name an active user on the target');
      reassignTo = user.id;
    }
    const users = new Map<string, string>();
    const unmatchedPeople: string[] = [];
    for (const user of sourceUsers) {
      const match = targetByEmail.get(user.email.toLowerCase());
      if (match) users.set(user.id, match);
      else { unmatchedPeople.push(user.email.toLowerCase()); if (reassignTo) users.set(user.id, reassignTo); }
    }
    const sourceDepartments = await source.department.findMany({ where: { id: { in: [...referenced.department] } }, select: { id: true, name: true } });
    const targetDepartments = await target.department.findMany({ select: { id: true, name: true } });
    const departmentByName = new Map(targetDepartments.map((row) => [row.name.trim().toLowerCase(), row.id]));
    const departments = new Map<string, string>();
    const unmatchedDepartments: string[] = [];
    for (const row of sourceDepartments) {
      const match = departmentByName.get(row.name.trim().toLowerCase());
      if (match) departments.set(row.id, match); else unmatchedDepartments.push(row.name);
    }
    const sourceTeams = await source.team.findMany({ where: { id: { in: [...referenced.team] } }, select: { id: true, name: true, department: { select: { name: true } } } });
    const targetTeams = await target.team.findMany({ select: { id: true, name: true, department: { select: { name: true } } } });
    const teamKey = (row: { name: string; department: { name: string } | null }) => `${row.department?.name.trim().toLowerCase()}|${row.name.trim().toLowerCase()}`;
    const teamByKey = new Map(targetTeams.map((row) => [teamKey(row), row.id]));
    const teams = new Map<string, string>();
    for (const row of sourceTeams) { const match = teamByKey.get(teamKey(row)); if (match) teams.set(row.id, match); }

    const counts = Object.fromEntries(COPY_MODELS.map((model) => [model, rows.get(model)!.length]));
    const alreadyOnTarget: Record<string, number> = {};
    for (const model of COPY_MODELS) alreadyOnTarget[model] = await delegate(target, model).count({ where: { id: { in: ids(model) } } });
    const conflicts = Object.values(alreadyOnTarget).some(Boolean);
    const blocked = conflicts || (unmatchedPeople.length > 0 && !reassignTo);

    process.stdout.write(`${JSON.stringify({
      mode: args.apply ? 'APPLY' : 'DRY_RUN', target: local ? 'LOOPBACK' : 'REMOTE', counts,
      people: { matched: sourceUsers.length - unmatchedPeople.length, unmatched: unmatchedPeople, reassignedTo: args.reassignUnmappedTo ?? null },
      departments: { matched: departments.size, unmatched: unmatchedDepartments }, teams: { referenced: referenced.team.size, matched: teams.size },
      alreadyOnTarget, ready: !blocked,
    }, null, 2)}\n`);
    if (!args.apply) return;
    if (conflicts) throw new Error('Some of these records are already on the target; run --rollback first or stop.');
    if (unmatchedPeople.length && !reassignTo) throw new Error('Some people have no account on the target; pass --reassign-unmapped-to <email>.');

    const maps: IdMaps = { users, departments, teams };
    const data = new Map(COPY_MODELS.map((model) => [model, rows.get(model)!.map((row) => mapRow(row, plans.get(model)!, maps))]));
    await target.$transaction(async (tx) => {
      for (const model of COPY_MODELS) {
        const values = data.get(model)!;
        for (let i = 0; i < values.length; i += CHUNK) await delegate(tx as unknown as PrismaClient, model).createMany({ data: values.slice(i, i + CHUNK) });
      }
    }, { maxWait: 10_000, timeout: 30 * 60 * 1000 });
    const after: Record<string, number> = {};
    for (const model of COPY_MODELS) after[model] = await delegate(target, model).count({ where: { id: { in: ids(model) } } });
    process.stdout.write(`${JSON.stringify({ completed: true, copied: after })}\n`);
  } finally {
    await source.$disconnect();
    await target.$disconnect();
  }
}

if (require.main === module) void main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.message : 'Copy failed'}\n`);
  process.exitCode = 1;
});
