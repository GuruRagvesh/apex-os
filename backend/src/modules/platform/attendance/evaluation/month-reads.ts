/**
 * Reads the attendance tables ONCE for a person and a range of days.
 *
 * Evaluating a day asks the database about 15 small questions (profile, shift,
 * policies, calendar, leave, punches, sessions, corrections). For a month that
 * was ~475 round trips, one day after another. This stands in for the database
 * client during a range: each table is loaded once, and the per-day questions
 * are answered from memory.
 *
 * It holds NO attendance rule. The evaluator and the services under it run
 * unchanged and ask the same questions; only where the rows come from differs.
 *
 * Safe by construction: rows come back in the database's own order, and any
 * table, call or filter this file does not know is sent to the database as is.
 * Writes always go to the database.
 */

/** Tables that belong to one person, narrowed to them (and to the days, where the column is a DATE). */
const PERSON_TABLES: Record<string, string | null> = {
  employeeAttendanceProfile: null,
  leaveRequest: null,
  workSession: 'date',
  attendancePunchEvidence: 'businessDate',
  attendanceRegularization: 'date',
  unreportedAbsenceDecision: 'businessDate',
};

/** Company set-up tables: a handful of rows each. */
const COMPANY_TABLES: Record<string, string | null> = {
  holidayCalendar: null,
  weeklyOffPolicy: null,
  shiftPolicy: null,
  attendancePolicy: null,
  leavePolicy: null,
  holiday: 'date',
  businessDayOverride: 'date',
};

/** Single-row lookups repeated with the same key every day. */
const REPEATED_LOOKUPS = new Set(['user', 'appSetting']);

const OPERATORS = new Set(['lte', 'gte', 'lt', 'gt', 'in', 'not', 'equals']);
const ARGS = new Set(['where', 'orderBy', 'select', 'include', 'take']);

class NotSupported extends Error {}

const isPlain = (v: unknown): v is Record<string, any> =>
  typeof v === 'object' && v !== null && !(v instanceof Date) && !Array.isArray(v);

/** A DATE column is compared by its day, as PostgreSQL does; everything else by its value. */
function comparable(value: any, dateOnly: boolean): any {
  if (value instanceof Date) {
    return dateOnly ? Date.parse(value.toISOString().slice(0, 10)) : value.getTime();
  }
  return value;
}

function fieldMatches(actual: any, condition: any, dateOnly: boolean): boolean {
  const same = (expected: any) =>
    expected === null ? actual === null : actual !== null && comparable(actual, dateOnly) === comparable(expected, dateOnly);
  if (!isPlain(condition)) return same(condition);

  return Object.entries(condition).every(([op, expected]) => {
    if (expected === undefined) return true;
    if (!OPERATORS.has(op) || isPlain(expected)) throw new NotSupported(op);
    if (op === 'equals') return same(expected);
    if (op === 'in') return (expected as any[]).some(same);
    // SQL: a comparison with an empty value is never true.
    if (op === 'not') return expected === null ? actual !== null : actual !== null && !same(expected);
    if (actual === null) return false;
    const a = comparable(actual, dateOnly);
    const b = comparable(expected, dateOnly);
    return op === 'lte' ? a <= b : op === 'gte' ? a >= b : op === 'lt' ? a < b : a > b;
  });
}

function rowMatches(row: any, where: Record<string, any>, dateColumn: string | null): boolean {
  return Object.entries(where).every(([key, condition]) => {
    if (condition === undefined) return true;
    if (key === 'OR') return (condition as any[]).some((part) => rowMatches(row, part, dateColumn));
    if (key === 'AND' || key === 'NOT' || !(key in row)) throw new NotSupported(key);
    return fieldMatches(row[key], condition, key === dateColumn);
  });
}

/** Every column a filter reads, so a narrowed `select` still loads what is needed to filter by. */
function columnsOf(where: Record<string, any>): string[] {
  return Object.entries(where).flatMap(([key, value]) =>
    key === 'OR' ? (value as any[]).flatMap(columnsOf) : value === undefined ? [] : [key]);
}

/** `{ userId_businessDate: { userId, businessDate } }` is the same filter as its two parts. */
function flattenKey(where: Record<string, any>): Record<string, any> {
  const [only, ...rest] = Object.entries(where);
  return only && rest.length === 0 && only[0].includes('_') && isPlain(only[1]) ? only[1] : where;
}

/**
 * A stand-in for `client` covering `userId` from `from` to `to` (yyyy-MM-dd,
 * both included). Use it for one request only: it does not see later changes.
 */
export function monthReads<T extends object>(client: T, userId: string, from: string, to: string): T {
  const range = { gte: new Date(`${from}T00:00:00.000Z`), lte: new Date(`${to}T00:00:00.000Z`) };
  const loads = new Map<string, Promise<any>>();
  const once = (key: string, load: () => Promise<any>) => {
    if (!loads.has(key)) loads.set(key, load());
    return loads.get(key)!;
  };

  const table = (name: string, delegate: any) => {
    const personal = name in PERSON_TABLES;
    const dateColumn = personal ? PERSON_TABLES[name] : COMPANY_TABLES[name];

    const read = async (action: string, args: any = {}) => {
      const direct = () => delegate[action](args);
      if (Object.keys(args).some((k) => !ARGS.has(k)) || (args.select && args.include)) return direct();
      const where = action === 'findUnique' ? flattenKey(args.where ?? {}) : args.where ?? {};
      if (personal && where.userId !== userId) return direct();
      // A day outside the range was never loaded, so it must not look empty.
      if (dateColumn) {
        const day = where[dateColumn];
        if (!(day instanceof Date) || comparable(day, true) < range.gte.getTime() || comparable(day, true) > range.lte.getTime()) return direct();
      }

      const columns = Array.from(new Set(columnsOf(where))).sort();
      const select = args.select
        ? { ...args.select, ...Object.fromEntries(columns.map((c) => [c, true])) }
        : undefined;
      const query = {
        where: { ...(personal ? { userId } : {}), ...(dateColumn ? { [dateColumn]: range } : {}) },
        ...(args.orderBy ? { orderBy: args.orderBy } : {}),
        ...(select ? { select } : {}),
        ...(args.include ? { include: args.include } : {}),
      };
      const rows: any[] = await once(`${name}:${JSON.stringify(query)}`, () => delegate.findMany(query));

      let found: any[];
      try {
        found = rows.filter((row) => rowMatches(row, where, dateColumn));
      } catch (error) {
        if (error instanceof NotSupported) return direct();
        throw error;
      }
      if (args.take !== undefined) {
        if (args.take < 0) return direct();
        found = found.slice(0, args.take);
      }
      const shaped = found.map((row) =>
        args.select ? Object.fromEntries(Object.keys(args.select).filter((k) => args.select[k]).map((k) => [k, row[k]])) : { ...row });
      return action === 'findMany' ? shaped : shaped[0] ?? null;
    };

    return new Proxy(delegate, {
      get: (target, action: string) =>
        action === 'findMany' || action === 'findFirst' || action === 'findUnique'
          ? (args: any) => read(action, args)
          : target[action],
    });
  };

  const repeated = (name: string, delegate: any) =>
    new Proxy(delegate, {
      get: (target, action: string) =>
        action === 'findUnique'
          ? (args: any) => once(`${name}:${JSON.stringify(args)}`, () => target.findUnique(args))
          : target[action],
    });

  const tables = new Map<string, any>();
  return new Proxy(client, {
    get: (target: any, name: string | symbol) => {
      const value = target[name];
      if (typeof name !== 'string' || !value) return value;
      const known = name in PERSON_TABLES || name in COMPANY_TABLES;
      if (!known && !REPEATED_LOOKUPS.has(name)) return value;
      if (!tables.has(name)) tables.set(name, known ? table(name, value) : repeated(name, value));
      return tables.get(name);
    },
  });
}

/** The same service, reading through other parts. Its rules, and any state it keeps, stay shared. */
export function readingThrough<S extends object>(service: S, parts: Record<string, unknown>): S {
  return Object.assign(Object.create(service), parts);
}
