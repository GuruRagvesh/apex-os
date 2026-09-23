import { WorkdayReminderService } from '../../src/modules/platform/workday/reminders/workday-reminder.service';
import { DEFAULT_REMINDER_SETTINGS } from '../../src/modules/platform/workday/reminders/workday-reminder.types';
import { createReminderStore } from './workday-reminder-store';
import { makeRawSqlDouble } from './raw-sql-double';
import { createTvaDouble } from './tva-double';

/**
 * The reminder service, wired to doubles that refuse what PostgreSQL refuses.
 *
 * A HELPER, not a spec. It used to live inside the service spec, which meant
 * any other file wanting the same rig had to import from a .spec file -- and
 * importing a spec runs its tests again inside the importer. Sixty-seven tests
 * executing twice is not a failure anybody sees; it is just wasted time and a
 * confusing count.
 */

export const NOW = new Date('2026-09-04T09:00:00.000Z'); // 14:30 IST
export const SESSION = 'sess-1';
export const USER = 'user-1';
export const BREAK = 'brk-1';

export function build(options: {
  seeds?: any[];
  settings?: Partial<typeof DEFAULT_REMINDER_SETTINGS>;
  session?: any;
  breakLog?: any;
  scheduledEnd?: string | null;
  /**
   * ShiftContext, as DailyContextService.resolveDailyContext would return it.
   * Absent (undefined) means no shift assigned -- distinct from an explicit
   * `null`, which this rig treats the same way; both read as "no shift".
   */
  shift?: { startTime: string; minimumWorkingMinutes: number } | null;
  /** AttendancePolicyContext's required-presence figure, the resolver's fallback. */
  attendancePolicyMinutes?: number | null;
  /**
   * What DailyAttendanceEvaluatorService.evaluate() would report as the
   * EFFECTIVE punch in -- an approved correction already folded over the raw
   * evidence, exactly as Attendance itself resolves it. Not a raw evidence row.
   */
  punchInAt?: Date | null;
  canReach?: boolean;
  handOff?: boolean;
  now?: Date;
} = {}) {
  // MUTABLE, so a test can watch a repeat cycle actually repeat. It used to be
  // captured once, which meant the claim filter kept comparing against the
  // original instant: a reminder re-armed for five minutes later was never
  // claimable again, and a cycle test could only ever observe its first ring.
  let now = options.now ?? NOW;
  const advanceTo = (next: Date) => { now = next; };
  const store = createReminderStore(options.seeds ?? []);

  const claimStatements: string[] = [];
  const raw = makeRawSqlDouble((sql) => {
    claimStatements.push(sql);
    // Stands in for the UPDATE ... RETURNING. Deliberately mirrors only the
    // row selection, never the locking: SKIP LOCKED is an engine behaviour and
    // pretending to reproduce it here would be the double lying about the one
    // thing it cannot know.
    const due = store.rows
      .filter((r) => ['SCHEDULED', 'SNOOZED'].includes(r.status) && +r.dueAt <= +now)
      .sort((a, b) => +a.dueAt - +b.dueAt)
      .slice(0, 50);
    for (const r of due) {
      Object.assign(r, {
        status: 'DELIVERING',
        deliveryClaimId: 'claim-x',
        deliveryClaimedAt: now,
        deliveryAttemptCount: r.deliveryAttemptCount + 1,
      });
    }
    return due.map((r) => ({ ...r }));
  });

  const prisma: any = {
    ...raw,
    workdayReminder: store.table,
    workSession: {
      findUnique: jest.fn(async () =>
        options.session === undefined
          ? { id: SESSION, status: 'ON_BREAK', logoutAt: null }
          : options.session,
      ),
    },
    breakLog: {
      findUnique: jest.fn(async () =>
        options.breakLog === undefined
          ? { id: BREAK, startAt: new Date(+now - 15 * 60_000), endAt: null }
          : options.breakLog,
      ),
    },
  };

  const settings = {
    companySettings: jest.fn(async () => ({
      ...DEFAULT_REMINDER_SETTINGS,
      enabled: true,
      ...(options.settings ?? {}),
    })),
    resolveSoundFor: jest.fn(async () => 'bell'),
    resolveScheduledEndFor: jest.fn(async () =>
      options.scheduledEnd === undefined ? '18:30' : options.scheduledEnd,
    ),
  };

  const eventLogger = { log: jest.fn(async () => undefined) };
  const tva = createTvaDouble(now);
  const channel = {
    channel: 'in-app',
    canReach: jest.fn(async (_userId: string) => options.canReach ?? true),
    deliver: jest.fn(async (_envelope: any) => ({ handedOff: options.handOff ?? true })),
  };

  // Stands in for BOTH DailyContextService and DailyAttendanceEvaluatorService.
  // A double, not the real services, for the same reason the rest of this rig
  // is doubled: the reminder service's own tests are about the reminder's
  // logic, not about re-proving the attendance context resolver or the
  // evaluator -- those already have their own suites.
  const dailyContext = {
    resolveDailyContext: jest.fn(async () => ({
      shift: options.shift === undefined ? null : options.shift,
      attendancePolicy:
        options.attendancePolicyMinutes === undefined
          ? null
          : { minimumWorkingMinutes: options.attendancePolicyMinutes },
    })),
  };
  const evaluator = {
    evaluate: jest.fn(async () => ({
      punchInAt: options.punchInAt === undefined ? null : options.punchInAt,
    })),
  };

  const service = new WorkdayReminderService(
    prisma,
    settings as any,
    eventLogger as any,
    tva as any,
    dailyContext as any,
    evaluator as any,
    [channel] as any,
  );

  return {
    service, store, settings, eventLogger, channel, prisma, raw, claimStatements,
    dailyContext, evaluator,
    now,
    /** Move the rig's clock. The service still takes its own `now` argument. */
    advanceTo,
    /** Run a pass AT a moment, so the claim filter and the service agree. */
    tickAt: (at: Date) => { advanceTo(at); return service.runDueReminders(at); },
  };
}
