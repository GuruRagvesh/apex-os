import { Injectable, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';

/** User list operations that must never return a system principal unless asked. */
const USER_LIST_ACTIONS = new Set(['findMany', 'count', 'groupBy', 'aggregate']);

function mentionsSystemFlag(where: unknown): boolean {
  return JSON.stringify(where ?? {}).includes('"isSystemAccount"');
}

/**
 * Keeps system principals (the non-login "Deleted account") out of every user
 * list, count, directory, selector and report. A query that names
 * `isSystemAccount` itself is left exactly as written; point lookups
 * (findUnique/findFirst) are unchanged.
 */
export const excludeSystemAccounts: Prisma.Middleware = async (params, next) => {
  if (params.model === 'User' && USER_LIST_ACTIONS.has(params.action)) {
    const args = (params.args ??= {});
    if (!mentionsSystemFlag(args.where)) {
      args.where = args.where ? { AND: [args.where, { isSystemAccount: false }] } : { isSystemAccount: false };
    }
  }
  return next(params);
};

/** Model reads: running one again cannot change data. Raw queries are excluded (they may write). */
const READ_ACTIONS = new Set([
  'findUnique', 'findUniqueOrThrow', 'findFirst', 'findFirstOrThrow', 'findMany', 'count', 'aggregate', 'groupBy',
]);

/**
 * The connection the query was sent on was closed or reset under it, which is
 * what every pooled connection looks like right after Postgres restarts. A
 * fresh connection usually works at once. Not included: "recovery mode" and
 * pool timeouts, where an immediate second attempt only adds load (those
 * answer 503 with Retry-After instead, see RequestIdExceptionFilter).
 */
const DROPPED_CONNECTION_MESSAGES = [
  'server has closed the connection',
  'connection reset by peer',
  'error opening a tls connection',
  'connection terminated unexpectedly',
  'terminating connection due to administrator command',
];

export function isDroppedConnection(error: unknown): boolean {
  const code = typeof (error as any)?.code === 'string' ? (error as any).code : '';
  if (code === 'P1017') return true; // Server has closed the connection
  const message = String((error as any)?.message ?? '').toLowerCase();
  return DROPPED_CONNECTION_MESSAGES.some((part) => message.includes(part));
}

export const DROPPED_CONNECTION_RETRY_DELAY_MS = 250;

/**
 * Production answered 500 on every page for a while after each Postgres
 * restart: requests kept landing on pooled connections the server had already
 * closed. A model READ that fails that way is sent once more, on a fresh
 * connection. Writes are never retried (the first attempt may have been
 * applied), and nothing inside a transaction is (its connection is gone).
 */
export const retryReadOnDroppedConnection: Prisma.Middleware = async (params, next) => {
  try {
    return await next(params);
  } catch (error) {
    if (params.runInTransaction || !params.model || !READ_ACTIONS.has(params.action) || !isDroppedConnection(error)) {
      throw error;
    }
    await new Promise((resolve) => setTimeout(resolve, DROPPED_CONNECTION_RETRY_DELAY_MS));
    return next(params);
  }
};

/**
 * Memory budget for the database client. Staging (512 MB) ran out of memory
 * after #231: the query engine keeps a prepared copy of every distinct query
 * on every pooled connection, and the default pool size follows the CPU count.
 * Five connections with the per-connection statement cache off measured about
 * 35-60 MB lower at peak under the same load (docs/analytics-audit/07-memory.md).
 * A value already present in DATABASE_URL always wins, so an operator can
 * raise either one without a code change.
 *
 * Staging only (APP_ENV=staging): production has 2 GB and keeps Prisma's own
 * defaults (pool of physical CPUs x 2 + 1, statement cache of 100 per
 * connection), exactly as before. Every other environment is left unchanged too.
 */
export const DATABASE_MEMORY_DEFAULTS = { connection_limit: '5', statement_cache_size: '0' } as const;

export function databaseUrlWithMemoryDefaults(raw: string | undefined, appEnv: string | undefined): string | undefined {
  if (!raw || (appEnv ?? '').trim().toLowerCase() !== 'staging') return raw;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return raw; // Prisma reports an unusable URL itself, as before.
  }
  if (url.protocol !== 'postgresql:' && url.protocol !== 'postgres:') return raw;
  for (const [key, value] of Object.entries(DATABASE_MEMORY_DEFAULTS)) {
    if (!url.searchParams.has(key)) url.searchParams.set(key, value);
  }
  return url.toString();
}

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  constructor() {
    const raw = process.env.DATABASE_URL;
    const url = databaseUrlWithMemoryDefaults(raw, process.env.APP_ENV);
    // Outside staging the client is created exactly as before: no options at all.
    super(url && url !== raw ? { datasources: { db: { url } } } : undefined);
    this.$use(retryReadOnDroppedConnection);
    this.$use(excludeSystemAccounts);
  }

  async onModuleInit() {
    await this.$connect();
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}
