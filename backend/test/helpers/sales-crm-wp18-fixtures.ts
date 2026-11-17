/**
 * An in-memory stand-in for the two WP-18 settings tables, with exactly the Prisma calls the settings services make.
 * It records the raw lock statements so a test can assert the lock order. Real locking and real concurrency are
 * proven by the PostgreSQL suite (test/integration-pg/s18-sales-crm-settings.int-spec.ts), not here.
 */

export interface FakeConfigRow {
  id: string;
  key: string;
  config: any;
  version: number;
  updatedById: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface FakeProfileRow {
  id: string;
  key: string;
  companyName: string;
  companyAddress: string;
  timezone: string;
  currency: string;
  contactDetails: string;
  updatedById: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const USERS: Record<string, string> = { admin: 'Asha Admin', manager: 'Manoj Manager' };
const clone = <T>(value: T): T => (value === undefined ? value : JSON.parse(JSON.stringify(value)));

export function createSettingsFake() {
  let clock = Date.parse('2026-11-17T08:00:00.000Z');
  const tick = () => new Date((clock += 1000));
  let seq = 0;
  const configs: FakeConfigRow[] = [];
  const profiles: FakeProfileRow[] = [];
  const idempotency: Array<{ key: string; scope: string; responseHash: string; createdAt: Date }> = [];
  const locks: string[] = [];
  const auditRows: any[] = [];

  const withUser = (row: any, include?: any) => (row && include?.updatedBy ? { ...clone(row), createdAt: row.createdAt, updatedAt: row.updatedAt, updatedBy: row.updatedById ? { id: row.updatedById, name: USERS[row.updatedById] ?? row.updatedById } : null } : row ? { ...clone(row), createdAt: row.createdAt, updatedAt: row.updatedAt } : null);

  const matches = (row: FakeConfigRow, where: any = {}) => {
    if (where.key !== undefined) {
      if (typeof where.key === 'string' && row.key !== where.key) return false;
      if (typeof where.key === 'object' && where.key.startsWith !== undefined && !row.key.startsWith(where.key.startsWith)) return false;
    }
    if (where.version !== undefined) {
      if (typeof where.version === 'number' && row.version !== where.version) return false;
      if (typeof where.version === 'object' && where.version.lt !== undefined && !(row.version < where.version.lt)) return false;
    }
    if (where.updatedById !== undefined && row.updatedById !== where.updatedById) return false;
    if (where.config?.path && row.config?.[where.config.path[0]] !== where.config.equals) return false;
    if (where.createdAt?.gte !== undefined && row.createdAt < where.createdAt.gte) return false;
    return true;
  };
  const sortRows = (rows: FakeConfigRow[], orderBy: any) => {
    const direction = orderBy?.version === 'desc' ? -1 : 1;
    return [...rows].sort((a, b) => (a.version - b.version) * direction);
  };

  const db: any = {
    salesCrmConfiguration: {
      findUnique: jest.fn(async ({ where, include }: any) => withUser(configs.find((row) => row.key === where.key), include)),
      findFirst: jest.fn(async ({ where, orderBy, select }: any) => {
        const row = sortRows(configs.filter((r) => matches(r, where)), orderBy)[0];
        return row ? (select ? { version: row.version } : withUser(row)) : null;
      }),
      findMany: jest.fn(async ({ where, orderBy, take, include }: any) => sortRows(configs.filter((r) => matches(r, where)), orderBy).slice(0, take ?? Infinity).map((row) => withUser(row, include))),
      create: jest.fn(async ({ data }: any) => {
        if (configs.some((row) => row.key === data.key)) throw Object.assign(new Error('Unique constraint failed on key'), { code: 'P2002' });
        const now = tick();
        const row: FakeConfigRow = { id: `cfg${++seq}`, key: data.key, config: clone(data.config), version: data.version ?? 1, updatedById: data.updatedById ?? null, createdAt: now, updatedAt: now };
        configs.push(row);
        return withUser(row);
      }),
      updateMany: jest.fn(async ({ where, data }: any) => {
        const rows = configs.filter((row) => matches(row, where));
        rows.forEach((row) => Object.assign(row, { config: clone(data.config), version: data.version, updatedById: data.updatedById, updatedAt: tick() }));
        return { count: rows.length };
      }),
    },
    salesCrmCompanyProfile: {
      findUnique: jest.fn(async ({ where, include }: any) => withUser(profiles.find((row) => row.key === where.key), include)),
      create: jest.fn(async ({ data }: any) => {
        const now = tick();
        const row = { id: `cp${++seq}`, ...data, createdAt: now, updatedAt: now };
        profiles.push(row);
        return withUser(row);
      }),
      update: jest.fn(async ({ where, data }: any) => {
        const row = profiles.find((candidate) => candidate.key === where.key)!;
        Object.assign(row, data, { updatedAt: tick() });
        return withUser(row);
      }),
    },
    user: { findMany: jest.fn(async ({ where }: any) => (where?.id?.in ?? []).filter((id: string) => USERS[id]).map((id: string) => ({ id, name: USERS[id] }))) },
    salesCrmServiceLine: { findMany: jest.fn(async () => [{ name: 'Cloud Services' }, { name: 'Cybersecurity' }]) },
    salesCrmIdempotencyKey: {
      findUnique: jest.fn(async ({ where }: any) => idempotency.find((row) => row.key === where.key) ?? null),
      create: jest.fn(async ({ data }: any) => {
        if (idempotency.some((row) => row.key === data.key)) throw Object.assign(new Error('dup'), { code: 'P2002' });
        const row = { ...data, createdAt: tick() };
        idempotency.push(row);
        return row;
      }),
    },
    $queryRaw: jest.fn(async (strings: TemplateStringsArray, ...values: any[]) => {
      const sql = strings.join('?');
      locks.push(`row:${values[0]}`);
      if (sql.includes('sales_crm_configurations')) {
        const row = configs.find((candidate) => candidate.key === values[0]);
        return row ? [{ id: row.id, key: row.key, version: row.version }] : [];
      }
      return [];
    }),
    $executeRaw: jest.fn(async (_strings: TemplateStringsArray, ...values: any[]) => {
      locks.push(`advisory:${values[0]}`);
      return 1;
    }),
  };
  /** Runs the callback against the same store; a thrown error rolls back by restoring a copy taken before it ran. */
  db.$transaction = jest.fn(async (fn: (tx: any) => Promise<any>) => {
    const saved = { configs: configs.map((row) => ({ ...row, config: clone(row.config) })), profiles: profiles.map((row) => ({ ...row })), idempotency: [...idempotency], audit: [...auditRows] };
    try {
      return await fn(db);
    } catch (error) {
      configs.splice(0, configs.length, ...saved.configs);
      profiles.splice(0, profiles.length, ...saved.profiles);
      idempotency.splice(0, idempotency.length, ...saved.idempotency);
      auditRows.splice(0, auditRows.length, ...saved.audit);
      throw error;
    }
  });

  const audit = { record: jest.fn(async (input: any) => auditRows.push(clone(input))) };
  const events = { deliverAfterCommit: jest.fn() };
  return { db, configs, profiles, idempotency, locks, auditRows, audit, events };
}
