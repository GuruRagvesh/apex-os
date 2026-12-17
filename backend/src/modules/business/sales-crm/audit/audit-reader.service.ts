import { BadRequestException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../../prisma/prisma.service';
import { ResolvedCrmScope, SalesAccessService } from '../../../../common/services/sales-access.service';
import { SALES_CRM_ERROR } from '../common/sales-crm-errors';
import {
  APEX_ENTITY_PREFIX,
  LEGACY_IDENTITY_ACTIONS,
  LEGACY_IDENTITY_COLLECTIONS,
  LEGACY_IDENTITY_PREFIXES,
  actionLabel,
  actionSeverity,
  apexActionNames,
  apexEntityType,
  apexEntityTypesFor,
  ALL_AUDIT_ACTIONS,
  catalogueFilterOptions,
  catalogueMatches,
  isApexAction,
  isLegacyAction,
  legacyCollectionsFor,
  legacyEntityType,
} from './audit-catalogue';
import { AuditFieldVisibility, redactAuditPayload, visibilityFromActions } from './audit-redaction';
import { AuditQueryDto } from './dto/audit-query.dto';
import { SalesCrmAuthorizationService } from '../access/sales-crm-authorization.service';

export const AUDIT_TOTAL_CAP = 10_000;
const MAX_RANGE_DAYS = 366;
const FILTER_ACTOR_LIMIT = 1000;

export interface AuditActor {
  kind: 'apex' | 'legacy' | 'unknown' | 'system';
  id?: string;
  name: string;
}

export interface AuditSummary {
  recordId: string;
  source: 'apex' | 'legacy';
  occurredAt: string;
  action: string;
  actionLabel: string;
  entityType: string;
  entityId: string | null;
  status: string | null;
  actor: AuditActor;
}

/** What the Apex activity log asks for. `actorIds` narrows inside the caller's scope (null: no person or department filter). */
export interface AuditFeedFilter {
  actorIds: string[] | null;
  ranges: Array<{ gte?: Date; lte?: Date }>;
  action?: string;
  /** Canonical record type, as in the catalogue ("lead", "master_data"). */
  entityType?: string;
  severity?: string;
  search?: string;
}

export interface AuditFeedItem extends AuditSummary {
  severity: 'critical' | 'warning' | 'info';
  before: unknown;
  after: unknown;
  metadata: unknown;
  ipAddress: string | null;
  userAgent: string | null;
}

interface Row {
  source: 'apex' | 'legacy';
  id: string;
  cursor_at: string;
  occurred_at: Date;
  action: string;
  entity_type: string;
  entity_id: string | null;
  status: string | null;
  actor_id: string | null;
  actor_name: string | null;
  legacy_user_id: string | null;
  legacy_name: string | null;
}

type DetailRow = Row & { before: unknown; after: unknown; metadata: unknown; ip_address: string | null; user_agent: string | null };

interface Cursor {
  t: string;
  s: 'apex' | 'legacy';
  id: string;
}

function notFound(): NotFoundException {
  return new NotFoundException({ code: SALES_CRM_ERROR.AUDIT_NOT_FOUND, message: 'That audit record does not exist or is outside your audit scope.' });
}

function badQuery(message: string): BadRequestException {
  return new BadRequestException({ code: SALES_CRM_ERROR.AUDIT_QUERY_INVALID, message });
}

export function encodeCursor(cursor: Cursor): string {
  return Buffer.from(JSON.stringify(cursor), 'utf8').toString('base64url');
}

export function decodeCursor(value: string): Cursor {
  try {
    const parsed = JSON.parse(Buffer.from(value, 'base64url').toString('utf8'));
    if (typeof parsed?.t === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(parsed.t) && (parsed.s === 'apex' || parsed.s === 'legacy') && typeof parsed.id === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(parsed.id)) {
      return parsed;
    }
  } catch {
    // fall through
  }
  throw badQuery('The page cursor is not valid. Reload the list.');
}

/** The SQL text of a row's time with microseconds, so cursors never lose precision through a JavaScript Date. */
const CURSOR_AT = (column: Prisma.Sql) => Prisma.sql`to_char(${column} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

/**
 * The scoped audit reader (WP-18 routes 17-19, R08). It merges the shared Apex `activity_logs` (CRM rows only, picked by
 * the catalogue) with the imported source rows in `sales_crm_legacy_audit_logs`, deterministically ordered by
 * (time desc, source, id desc) with a keyset cursor. Scope is part of the WHERE of every data, count, option and detail
 * query, so it is applied before counting and paging; an id outside scope is indistinguishable from a missing one.
 *
 * Scope is actor-based (D7, from the entitlement): COMPANY sees every row; DEPARTMENT and TEAM see rows performed by the
 * people their scope covers (and their own); OWN sees their own. Legacy rows without an Apex actor and legacy identity
 * events are COMPANY only (D13).
 */
@Injectable()
export class AuditReaderService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: SalesAccessService,
    @Optional() private readonly authorization?: SalesCrmAuthorizationService,
  ) {}

  async list(query: AuditQueryDto, user: any) {
    const scope = await this.scopeFor(user);
    const limit = query.limit ?? 50;
    const range = this.range(query);
    const cursor = query.cursor ? decodeCursor(query.cursor) : null;
    const branches = this.branches(scope, user.id, query, range);
    if (!branches.apex && !branches.legacy) return { items: [], nextCursor: null, total: 0, totalCapped: false };

    const page = await this.prisma.$queryRaw<Row[]>(this.pageSql(branches, cursor, limit + 1));
    const counted = await this.prisma.$queryRaw<Array<{ n: bigint }>>(this.countSql(branches));
    const total = Number(counted[0]?.n ?? 0);
    const rows = page.slice(0, limit);
    const last = rows[rows.length - 1];
    return {
      items: rows.map((row) => this.summary(row)),
      nextCursor: page.length > limit && last ? encodeCursor({ t: last.cursor_at, s: last.source, id: last.id }) : null,
      total: Math.min(total, AUDIT_TOTAL_CAP),
      totalCapped: total > AUDIT_TOTAL_CAP,
    };
  }

  async detail(recordId: string, user: any) {
    const scope = await this.scopeFor(user);
    const [source, id] = recordId.split('.') as ['apex' | 'legacy', string];
    const branches = this.branches(scope, user.id, { source } as AuditQueryDto, null, id);
    const branch = source === 'apex' ? branches.apex : branches.legacy;
    if (!branch) throw notFound();
    const rows = await this.prisma.$queryRaw<DetailRow[]>(source === 'apex' ? this.apexDetailSql(branch) : this.legacyDetailSql(branch));
    const row = rows[0];
    if (!row) throw notFound();
    const visibility: AuditFieldVisibility = visibilityFromActions(user?.salesCrmEntitlement?.actions);
    const company = scope.level === 'COMPANY';
    return {
      ...this.summary(row),
      before: redactAuditPayload(row.before ?? null, visibility),
      after: redactAuditPayload(row.after ?? null, visibility),
      metadata: redactAuditPayload(row.metadata ?? null, visibility),
      ipAddress: company ? row.ip_address ?? null : null,
      userAgent: company ? row.user_agent ?? null : null,
    };
  }

  /** Actors in scope plus the static catalogue. No counts and no scans over rows outside the caller's scope. */
  async filterOptions(user: any) {
    const scope = await this.scopeFor(user);
    const company = scope.level === 'COMPANY';
    const ids = company ? null : this.actorIds(scope, user.id);
    const users = this.authorization
      ? await this.authorization.workspaceUsers(ids ?? undefined, FILTER_ACTOR_LIMIT)
      : []; // Without the membership-aware resolver there is no safe list: never fall back to the whole Apex directory.
    const legacyActors = company
      ? await this.prisma.salesCrmLegacyUserMap.findMany({ where: { apexUserId: null }, select: { legacyUserId: true, legacyFullName: true }, orderBy: { legacyFullName: 'asc' }, take: FILTER_ACTOR_LIMIT })
      : [];
    return {
      actors: [
        ...users.map((u) => ({ kind: 'apex' as const, id: u.id, name: u.name })),
        ...legacyActors.map((l) => ({ kind: 'legacy' as const, label: l.legacyFullName ?? 'Former CRM user' })),
      ],
      ...catalogueFilterOptions(),
    };
  }

  /**
   * The same rows for the Apex activity log (owner, 17 Dec 2026), which shows every Sales CRM entry beside Apex's own events.
   * Scope and redaction are exactly those of the CRM log; null means the caller may not read it. `scopeActorIds` is null for
   * COMPANY. `newest(n)` gives the first n rows in order and `open` adds the redacted details of the rows being shown.
   */
  async feed(user: any, filter: AuditFeedFilter) {
    const scope = await this.access.resolveAuditScope(user);
    if (!scope) return null;
    const company = scope.level === 'COMPANY';
    const scopeActorIds = company ? null : this.actorIds(scope, user.id);
    const where = this.feedBranches(scope, user.id, filter);
    const visibility = visibilityFromActions(user?.salesCrmEntitlement?.actions);
    const any = Boolean(where.apex || where.legacy);
    return {
      scopeActorIds,
      /** Exact numbers for the whole selection: in all, and by severity. */
      counts: async (): Promise<{ total: number; bySeverity: Record<string, number> }> => {
        const groups = any ? await this.prisma.$queryRaw<Array<{ action: string; n: bigint }>>(this.actionCountsSql(where)) : [];
        const bySeverity: Record<string, number> = {};
        let total = 0;
        for (const group of groups) {
          const n = Number(group.n);
          const severity = actionSeverity(group.action);
          total += n;
          bySeverity[severity] = (bySeverity[severity] ?? 0) + n;
        }
        return { total, bySeverity };
      },
      actorIds: async (): Promise<string[]> => (any ? (await this.prisma.$queryRaw<Array<{ id: string }>>(this.actorsSql(where))).map((row) => row.id) : []),
      newest: async (take: number): Promise<AuditSummary[]> => (any ? (await this.prisma.$queryRaw<Row[]>(this.pageSql(where, null, take))).map((row) => this.summary(row)) : []),
      open: async (rows: AuditSummary[]): Promise<AuditFeedItem[]> => {
        const idsOf = (source: 'apex' | 'legacy') => rows.filter((row) => row.source === source).map((row) => row.recordId.slice(source.length + 1));
        const load = async (source: 'apex' | 'legacy') => {
          const ids = idsOf(source);
          const branch = where[source];
          if (!ids.length || !branch) return [];
          const column = source === 'apex' ? Prisma.sql`a."id"` : Prisma.sql`l."id"`;
          const only = Prisma.sql`${branch} AND ${column} IN (${Prisma.join(ids)})`;
          return this.prisma.$queryRaw<DetailRow[]>(source === 'apex' ? this.apexDetailSql(only, ids.length) : this.legacyDetailSql(only, ids.length));
        };
        const details = new Map([...(await load('apex')), ...(await load('legacy'))].map((row) => [`${row.source}.${row.id}`, row]));
        return rows.map((row) => {
          const detail = details.get(row.recordId);
          return {
            ...row,
            severity: actionSeverity(row.action),
            before: redactAuditPayload(detail?.before ?? null, visibility),
            after: redactAuditPayload(detail?.after ?? null, visibility),
            metadata: redactAuditPayload(detail?.metadata ?? null, visibility),
            ipAddress: company ? detail?.ip_address ?? null : null,
            userAgent: company ? detail?.user_agent ?? null : null,
          };
        });
      },
    };
  }

  /** The scoped WHERE of each store with the Apex log's own filters added: people, several date ranges, severity and search. */
  private feedBranches(scope: ResolvedCrmScope, userId: string, filter: AuditFeedFilter): { apex: Prisma.Sql | null; legacy: Prisma.Sql | null } {
    if (filter.actorIds && !filter.actorIds.length) return { apex: null, legacy: null };
    if (filter.action && !(ALL_AUDIT_ACTIONS as string[]).includes(filter.action)) return { apex: null, legacy: null };
    const base = this.branches(scope, userId, { source: 'all', action: filter.action, entityType: filter.entityType } as AuditQueryDto, null);
    const severityActions = filter.severity ? ALL_AUDIT_ACTIONS.filter((action) => actionSeverity(action) === filter.severity) : null;
    const found = filter.search ? catalogueMatches(filter.search) : null;

    const extend = (where: Prisma.Sql | null, source: 'apex' | 'legacy'): Prisma.Sql | null => {
      if (!where) return null;
      const t = source === 'apex' ? Prisma.sql`a` : Prisma.sql`l`;
      const clauses = [where];
      if (filter.actorIds) clauses.push(Prisma.sql`${t}."userId" IN (${Prisma.join(filter.actorIds)})`);
      if (severityActions) clauses.push(severityActions.length ? Prisma.sql`${t}."action" IN (${Prisma.join(severityActions)})` : Prisma.sql`FALSE`);
      if (filter.ranges.length) {
        const at = (date: Date) => (source === 'apex' ? Prisma.sql`(${date}::timestamptz AT TIME ZONE 'UTC')` : Prisma.sql`${date}::timestamptz`);
        const each = filter.ranges.map((range) => Prisma.sql`(${range.gte ? Prisma.sql`${t}."createdAt" >= ${at(range.gte)}` : Prisma.sql`TRUE`} AND ${range.lte ? Prisma.sql`${t}."createdAt" <= ${at(range.lte)}` : Prisma.sql`TRUE`})`);
        clauses.push(Prisma.sql`(${Prisma.join(each, ' OR ')})`);
      }
      if (found && filter.search) {
        const text = filter.search.trim().toLowerCase();
        const actions = source === 'apex' ? found.actions : found.legacyActions;
        const entityTypes = found.entityTypes.flatMap((type) => (source === 'apex' ? apexEntityTypesFor(type) : legacyCollectionsFor(type)));
        const any: Prisma.Sql[] = [
          Prisma.sql`${t}."userId" IN (SELECT u."id" FROM "users" u LEFT JOIN "sales_crm_members" sm ON sm."userId" = u."id" WHERE position(${text} in lower(u."name")) > 0 OR position(${text} in lower(coalesce(sm."displayName", ''))) > 0)`,
        ];
        if (actions.length) any.push(Prisma.sql`${t}."action" IN (${Prisma.join(actions)})`);
        if (entityTypes.length) any.push(source === 'apex' ? Prisma.sql`a."entityType" IN (${Prisma.join(entityTypes)})` : Prisma.sql`l."collection" IN (${Prisma.join(entityTypes)})`);
        if (source === 'legacy') any.push(Prisma.sql`l."legacyUserId" IN (SELECT m."legacyUserId" FROM "sales_crm_legacy_user_maps" m WHERE position(${text} in lower(coalesce(m."legacyFullName", ''))) > 0)`);
        clauses.push(Prisma.sql`(${Prisma.join(any, ' OR ')})`);
      }
      return Prisma.join(clauses, ' AND ');
    };
    return { apex: extend(base.apex, 'apex'), legacy: extend(base.legacy, 'legacy') };
  }

  private actionCountsSql(branches: { apex: Prisma.Sql | null; legacy: Prisma.Sql | null }): Prisma.Sql {
    const parts: Prisma.Sql[] = [];
    if (branches.apex) parts.push(Prisma.sql`SELECT a."action" AS action FROM "activity_logs" a WHERE ${branches.apex}`);
    if (branches.legacy) parts.push(Prisma.sql`SELECT l."action" AS action FROM "sales_crm_legacy_audit_logs" l WHERE ${branches.legacy}`);
    return Prisma.sql`SELECT action, count(*) AS n FROM (${Prisma.join(parts, ' UNION ALL ')}) entries GROUP BY action`;
  }

  private actorsSql(branches: { apex: Prisma.Sql | null; legacy: Prisma.Sql | null }): Prisma.Sql {
    const parts: Prisma.Sql[] = [];
    if (branches.apex) parts.push(Prisma.sql`SELECT a."userId" AS id FROM "activity_logs" a WHERE ${branches.apex}`);
    if (branches.legacy) parts.push(Prisma.sql`SELECT l."userId" AS id FROM "sales_crm_legacy_audit_logs" l WHERE l."userId" IS NOT NULL AND ${branches.legacy}`);
    return Prisma.sql`SELECT DISTINCT id FROM (${Prisma.join(parts, ' UNION ALL ')}) people`;
  }

  private async scopeFor(user: any): Promise<ResolvedCrmScope> {
    const scope = await this.access.resolveAuditScope(user);
    // The guard already required crm.audit.view; a null here means a call that did not pass it. Fail closed.
    if (!scope) throw notFound();
    return scope;
  }

  private actorIds(scope: ResolvedCrmScope, userId: string): string[] {
    return scope.level === 'OWN' ? [userId] : [...new Set([userId, ...scope.userIds])];
  }

  private range(query: AuditQueryDto): { from?: Date; to?: Date } {
    const from = query.from ? new Date(query.from) : undefined;
    const to = query.to ? new Date(query.to) : undefined;
    if (from && to && from.getTime() > to.getTime()) throw badQuery('from must be on or before to.');
    if (from && to && to.getTime() - from.getTime() > MAX_RANGE_DAYS * 86_400_000) throw badQuery(`The date range can be at most ${MAX_RANGE_DAYS} days.`);
    return { from, to };
  }

  /**
   * The WHERE of each store, or null when a filter rules that store out. Every clause is parameterised; nothing from the
   * request is concatenated into SQL.
   */
  private branches(scope: ResolvedCrmScope, userId: string, query: AuditQueryDto, range: { from?: Date; to?: Date } | null, recordId?: string): { apex: Prisma.Sql | null; legacy: Prisma.Sql | null } {
    const company = scope.level === 'COMPANY';
    const ids = company ? null : this.actorIds(scope, userId);
    // An actor filter outside the caller's scope yields an empty page, never a 403 that would confirm the person exists.
    if (query.actorId && ids && !ids.includes(query.actorId)) return { apex: null, legacy: null };
    const source = query.source ?? 'all';

    let apex: Prisma.Sql | null = null;
    if (source !== 'legacy' && (!query.action || isApexAction(query.action))) {
      const clauses: Prisma.Sql[] = [
        query.action ? Prisma.sql`a."action" = ${query.action}` : Prisma.sql`a."action" IN (${Prisma.join(apexActionNames())})`,
        Prisma.sql`a."entityType" LIKE ${`${APEX_ENTITY_PREFIX}%`}`,
      ];
      if (query.entityType) clauses.push(Prisma.sql`a."entityType" IN (${Prisma.join(apexEntityTypesFor(query.entityType))})`);
      if (ids) clauses.push(Prisma.sql`a."userId" IN (${Prisma.join(ids)})`);
      if (query.actorId) clauses.push(Prisma.sql`a."userId" = ${query.actorId}`);
      if (query.entityId) clauses.push(Prisma.sql`a."entityId" = ${query.entityId}`);
      // activity_logs."createdAt" is a UTC timestamp without time zone.
      if (range?.from) clauses.push(Prisma.sql`a."createdAt" >= (${range.from}::timestamptz AT TIME ZONE 'UTC')`);
      if (range?.to) clauses.push(Prisma.sql`a."createdAt" <= (${range.to}::timestamptz AT TIME ZONE 'UTC')`);
      if (recordId) clauses.push(Prisma.sql`a."id" = ${recordId}`);
      if (!(query.entityType && apexEntityTypesFor(query.entityType).length === 0)) apex = Prisma.join(clauses, ' AND ');
    }

    let legacy: Prisma.Sql | null = null;
    if (source !== 'apex' && (!query.action || isLegacyAction(query.action))) {
      const clauses: Prisma.Sql[] = [Prisma.sql`TRUE`];
      if (query.action) clauses.push(Prisma.sql`l."action" = ${query.action}`);
      if (query.entityType) {
        const collections = legacyCollectionsFor(query.entityType);
        clauses.push(collections.length ? Prisma.sql`l."collection" IN (${Prisma.join(collections)})` : Prisma.sql`FALSE`);
      }
      if (ids) {
        // Below COMPANY: only rows with an Apex actor in scope, and never the source identity events.
        clauses.push(Prisma.sql`l."userId" IN (${Prisma.join(ids)})`);
        clauses.push(Prisma.sql`l."collection" NOT IN (${Prisma.join(LEGACY_IDENTITY_COLLECTIONS)})`);
        clauses.push(Prisma.sql`l."action" NOT IN (${Prisma.join([...LEGACY_IDENTITY_ACTIONS])})`);
        for (const prefix of LEGACY_IDENTITY_PREFIXES) clauses.push(Prisma.sql`l."action" NOT LIKE ${`${prefix}%`}`);
      }
      if (query.actorId) clauses.push(Prisma.sql`l."userId" = ${query.actorId}`);
      if (query.entityId) clauses.push(Prisma.sql`l."entityId" = ${query.entityId}`);
      if (range?.from) clauses.push(Prisma.sql`l."createdAt" >= ${range.from}::timestamptz`);
      if (range?.to) clauses.push(Prisma.sql`l."createdAt" <= ${range.to}::timestamptz`);
      if (recordId) clauses.push(Prisma.sql`l."id" = ${recordId}`);
      legacy = Prisma.join(clauses, ' AND ');
    }
    return { apex, legacy };
  }

  private apexSelect(where: Prisma.Sql, keyset: Prisma.Sql, limit: number | null, extra = Prisma.empty) {
    return Prisma.sql`
      SELECT 'apex'::text AS source, a."id", ${CURSOR_AT(Prisma.sql`(a."createdAt" AT TIME ZONE 'UTC')`)} AS cursor_at,
             (a."createdAt" AT TIME ZONE 'UTC') AS occurred_at, a."action", a."entityType" AS entity_type, a."entityId" AS entity_id,
             NULL::text AS status, a."userId" AS actor_id, COALESCE(NULLIF(btrim(sm."displayName"), ''), u."name") AS actor_name, NULL::text AS legacy_user_id, NULL::text AS legacy_name ${extra}
      FROM "activity_logs" a LEFT JOIN "users" u ON u."id" = a."userId"
      LEFT JOIN "sales_crm_members" sm ON sm."userId" = u."id"
      WHERE ${where} AND ${keyset}
      ORDER BY a."createdAt" DESC, a."id" COLLATE "C" DESC
      ${limit ? Prisma.sql`LIMIT ${limit}` : Prisma.empty}`;
  }

  private legacySelect(where: Prisma.Sql, keyset: Prisma.Sql, limit: number | null, extra = Prisma.empty) {
    return Prisma.sql`
      SELECT 'legacy'::text AS source, l."id", ${CURSOR_AT(Prisma.sql`l."createdAt"`)} AS cursor_at,
             l."createdAt" AS occurred_at, l."action", l."collection" AS entity_type, l."entityId" AS entity_id,
             l."status" AS status, l."userId" AS actor_id, COALESCE(NULLIF(btrim(sm."displayName"), ''), u."name") AS actor_name, l."legacyUserId" AS legacy_user_id, m."legacyFullName" AS legacy_name ${extra}
      FROM "sales_crm_legacy_audit_logs" l
      LEFT JOIN "users" u ON u."id" = l."userId"
      LEFT JOIN "sales_crm_members" sm ON sm."userId" = u."id"
      LEFT JOIN "sales_crm_legacy_user_maps" m ON m."legacyUserId" = l."legacyUserId"
      WHERE ${where} AND ${keyset}
      ORDER BY l."createdAt" DESC, l."id" COLLATE "C" DESC
      ${limit ? Prisma.sql`LIMIT ${limit}` : Prisma.empty}`;
  }

  /**
   * Keyset after (t, s, id) in the order (time desc, source asc, id desc). Each branch is limited separately on its own
   * indexed time column, then the two short lists are merged; this is exact because each branch returns its first rows.
   */
  private pageSql(branches: { apex: Prisma.Sql | null; legacy: Prisma.Sql | null }, cursor: Cursor | null, take: number): Prisma.Sql {
    const parts: Prisma.Sql[] = [];
    if (branches.apex) {
      const keyset = !cursor
        ? Prisma.sql`TRUE`
        : cursor.s === 'apex'
          ? Prisma.sql`(a."createdAt" < (${cursor.t}::timestamptz AT TIME ZONE 'UTC') OR (a."createdAt" = (${cursor.t}::timestamptz AT TIME ZONE 'UTC') AND a."id" COLLATE "C" < ${cursor.id}))`
          : Prisma.sql`a."createdAt" < (${cursor.t}::timestamptz AT TIME ZONE 'UTC')`;
      parts.push(Prisma.sql`(${this.apexSelect(branches.apex, keyset, take)})`);
    }
    if (branches.legacy) {
      const keyset = !cursor
        ? Prisma.sql`TRUE`
        : cursor.s === 'legacy'
          ? Prisma.sql`(l."createdAt" < ${cursor.t}::timestamptz OR (l."createdAt" = ${cursor.t}::timestamptz AND l."id" COLLATE "C" < ${cursor.id}))`
          : Prisma.sql`l."createdAt" <= ${cursor.t}::timestamptz`;
      parts.push(Prisma.sql`(${this.legacySelect(branches.legacy, keyset, take)})`);
    }
    return Prisma.sql`SELECT * FROM (${Prisma.join(parts, ' UNION ALL ')}) merged ORDER BY occurred_at DESC, source ASC, id COLLATE "C" DESC LIMIT ${take}`;
  }

  /** Capped exact count over the same scope and filters (D14): counting stops after 10,001 rows. */
  private countSql(branches: { apex: Prisma.Sql | null; legacy: Prisma.Sql | null }): Prisma.Sql {
    const cap = AUDIT_TOTAL_CAP + 1;
    const parts: Prisma.Sql[] = [];
    if (branches.apex) parts.push(Prisma.sql`(SELECT 1 FROM "activity_logs" a WHERE ${branches.apex} LIMIT ${cap})`);
    if (branches.legacy) parts.push(Prisma.sql`(SELECT 1 FROM "sales_crm_legacy_audit_logs" l WHERE ${branches.legacy} LIMIT ${cap})`);
    return Prisma.sql`SELECT count(*) AS n FROM (${Prisma.join(parts, ' UNION ALL ')}) counted`;
  }

  private apexDetailSql(where: Prisma.Sql, take = 1) {
    return this.apexSelect(where, Prisma.sql`TRUE`, take, Prisma.sql`, a."details"->'before' AS before, a."details"->'after' AS after, a."details"->'metadata' AS metadata, NULL::text AS ip_address, NULL::text AS user_agent`);
  }

  private legacyDetailSql(where: Prisma.Sql, take = 1) {
    return this.legacySelect(where, Prisma.sql`TRUE`, take, Prisma.sql`, l."beforeJson" AS before, l."afterJson" AS after, l."metadata" AS metadata, l."ipAddress" AS ip_address, l."userAgent" AS user_agent`);
  }

  private summary(row: Row): AuditSummary {
    return {
      recordId: `${row.source}.${row.id}`,
      source: row.source,
      occurredAt: new Date(row.occurred_at).toISOString(),
      action: row.action,
      actionLabel: actionLabel(row.source, row.action),
      entityType: row.source === 'apex' ? apexEntityType(row.entity_type) : legacyEntityType(row.entity_type),
      entityId: row.entity_id ?? null,
      status: row.status ?? null,
      actor: this.actor(row),
    };
  }

  /** Legacy actors are shown by name only: the source e-mail is never selected. */
  private actor(row: Row): AuditActor {
    if (row.actor_id) return { kind: 'apex', id: row.actor_id, name: row.actor_name ?? 'Unknown user' };
    if (row.source === 'legacy' && row.legacy_user_id) return { kind: 'legacy', name: row.legacy_name ?? 'Former CRM user' };
    if (row.source === 'legacy') return { kind: 'system', name: 'System' };
    return { kind: 'unknown', name: 'Unknown user' };
  }
}
