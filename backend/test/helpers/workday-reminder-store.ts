/**
 * An in-memory `workday_reminders` table that refuses what PostgreSQL refuses.
 *
 * WHY THIS EXISTS
 *
 * Almost every guarantee in the reminder subsystem is a claim about a WHERE
 * clause matching, or not matching, a row somebody else has already changed:
 *
 *   - completeDelivery only writes if it still holds the claim token
 *   - snooze only writes if the snooze count has not moved
 *   - resolve only writes if the reminder is not already terminal
 *   - one reminder per break, one end-reminder per session, ever
 *
 * A `jest.fn().mockResolvedValue({ count: 1 })` agrees with every one of those
 * claims whether or not the code makes them, which is precisely how a lock that
 * threw on every call once passed seventy-one tests. So this double actually
 * matches the WHERE, actually counts the rows it touched, and actually enforces
 * the two partial unique indexes the migration hand-writes -- the ones that are
 * invisible to schema.prisma and therefore easiest to forget are load-bearing.
 *
 * It is not PostgreSQL. It runs one operation at a time and knows nothing of
 * SKIP LOCKED, so it proves compare-and-swap logic, not engine concurrency.
 */

export interface ReminderSeed {
  id: string;
  userId: string;
  workSessionId: string;
  breakLogId?: string | null;
  type: 'BREAK_RESUME' | 'WORKDAY_END';
  dueAt: Date;
  status?: string;
  snoozeCount?: number;
  maxSnoozes?: number;
  deliveryClaimId?: string | null;
  deliveryClaimedAt?: Date | null;
  deliveryAttemptCount?: number;
  soundKey?: string;
  firstSentAt?: Date | null;
  lastSentAt?: Date | null;
  acknowledgedAt?: Date | null;
  action?: string | null;
}

const row = (seed: ReminderSeed) => ({
  breakLogId: null,
  status: 'SCHEDULED',
  snoozeCount: 0,
  maxSnoozes: 6,
  // The ring cycle. Defaulted here so a seed that does not care about repeats
  // still produces a row the service can count with -- an absent ringAttempt
  // makes every presentation key end in NaN, which looks like a formatting bug
  // rather than a missing column.
  ringAttempt: 0,
  maxRingAttempts: 3,
  deliveryClaimId: null,
  deliveryClaimedAt: null,
  deliveryAttemptCount: 0,
  soundKey: 'chime',
  firstSentAt: null,
  lastSentAt: null,
  acknowledgedAt: null,
  action: null,
  createdAt: new Date(),
  updatedAt: new Date(),
  ...seed,
});

/** Prisma's own P2002, near enough to be handled by the same catch. */
export class UniqueConstraintError extends Error {
  code = 'P2002';
  constructor(public target: string) {
    super(`Unique constraint failed on ${target}`);
  }
}

function matchesClause(value: any, clause: any): boolean {
  if (clause === null) return value === null || value === undefined;
  if (clause instanceof Date) return value instanceof Date && +value === +clause;
  if (clause && typeof clause === 'object' && !Array.isArray(clause)) {
    if ('in' in clause) return clause.in.includes(value);
    if ('notIn' in clause) return !clause.notIn.includes(value);
    if ('lt' in clause) return value !== null && value !== undefined && +value < +clause.lt;
    if ('lte' in clause) return value !== null && value !== undefined && +value <= +clause.lte;
    if ('gt' in clause) return value !== null && value !== undefined && +value > +clause.gt;
    if ('gte' in clause) return value !== null && value !== undefined && +value >= +clause.gte;
    if ('not' in clause) return !matchesClause(value, clause.not);
    throw new Error(`reminder store: unsupported operator ${JSON.stringify(clause)}`);
  }
  return value === clause;
}

function matches(r: any, where: any = {}): boolean {
  for (const [field, clause] of Object.entries(where)) {
    if (field === 'OR') {
      if (!(clause as any[]).some((sub) => matches(r, sub))) return false;
      continue;
    }
    if (field === 'AND') {
      if (!(clause as any[]).every((sub) => matches(r, sub))) return false;
      continue;
    }
    // Scoping is OPT-IN: a field the caller did not ask about must not narrow
    // the match, or a forgotten WHERE would silently look like a passing test.
    if (!(field in r)) return false;
    if (!matchesClause(r[field], clause)) return false;
  }
  return true;
}

function order(rows: any[], orderBy: any): any[] {
  if (!orderBy) return rows;
  const clauses = Array.isArray(orderBy) ? orderBy : [orderBy];
  return [...rows].sort((a, b) => {
    for (const clause of clauses) {
      const [field, dir] = Object.entries(clause)[0] as [string, string];
      const av = a[field];
      const bv = b[field];
      if (av === bv) continue;
      const cmp = av === null ? 1 : bv === null ? -1 : av < bv ? -1 : 1;
      return dir === 'desc' ? -cmp : cmp;
    }
    return 0;
  });
}

/**
 * The reminder subsystem as WorkdayService sees it.
 *
 * WorkdayService schedules and cancels reminders from its post-commit hooks.
 * Those calls are wrapped so a reminder failure can never break a break or a
 * workday -- which means an empty `{} as any` would ALSO pass every existing
 * workday test, silently, while the hooks did nothing. This records the calls
 * instead, so a suite can assert the hook fired and with what.
 */
export function createReminderHookDouble() {
  return {
    scheduleBreakReminder: jest.fn(async (_input: any) => null),
    scheduleWorkdayEndReminder: jest.fn(async (_input: any) => null),
    cancelForBreakEnd: jest.fn(async (_breakLogId: string) => 0),
    cancelForWorkdayEnd: jest.fn(async (_workSessionId: string) => 0),
  };
}

export function createReminderStore(seeds: ReminderSeed[] = []) {
  const rows: any[] = seeds.map(row);
  let nextId = rows.length + 1;

  /** The two partial unique indexes the migration writes by hand. */
  const assertIndexes = (candidate: any) => {
    if (
      candidate.breakLogId !== null &&
      rows.some((r) => r.breakLogId === candidate.breakLogId)
    ) {
      throw new UniqueConstraintError('workday_reminders_one_per_break_key');
    }
    if (
      candidate.type === 'WORKDAY_END' &&
      rows.some((r) => r.type === 'WORKDAY_END' && r.workSessionId === candidate.workSessionId)
    ) {
      throw new UniqueConstraintError('workday_reminders_one_end_per_session_key');
    }
  };

  const table = {
    create: jest.fn(async ({ data }: any) => {
      const candidate = row({ id: data.id ?? `rem-${nextId++}`, ...data });
      // The CHECK constraint, which is also invisible to schema.prisma.
      const breakOk =
        (candidate.type === 'BREAK_RESUME' && candidate.breakLogId !== null) ||
        (candidate.type === 'WORKDAY_END' && candidate.breakLogId === null);
      if (!breakOk) throw new Error('workday_reminders_type_matches_break violated');
      if (candidate.snoozeCount < 0) {
        throw new Error('workday_reminders_snooze_count_non_negative violated');
      }
      assertIndexes(candidate);
      rows.push(candidate);
      return { ...candidate };
    }),

    findFirst: jest.fn(async ({ where, orderBy }: any) => {
      const hit = order(rows.filter((r) => matches(r, where)), orderBy)[0];
      return hit ? { ...hit } : null;
    }),

    findMany: jest.fn(async ({ where, orderBy, take }: any = {}) => {
      const hits = order(rows.filter((r) => matches(r, where)), orderBy);
      return (take ? hits.slice(0, take) : hits).map((r) => ({ ...r }));
    }),

    updateMany: jest.fn(async ({ where, data }: any) => {
      const hits = rows.filter((r) => matches(r, where));
      for (const hit of hits) Object.assign(hit, data, { updatedAt: new Date() });
      return { count: hits.length };
    }),

    count: jest.fn(async ({ where }: any = {}) => rows.filter((r) => matches(r, where)).length),
  };

  return {
    table,
    rows,
    byId: (id: string) => rows.find((r) => r.id === id),
    /** What the scheduler's raw claim query would return, for the rows it owns. */
    seed: (seed: ReminderSeed) => {
      const created = row(seed);
      assertIndexes(created);
      rows.push(created);
      return created;
    },
  };
}
