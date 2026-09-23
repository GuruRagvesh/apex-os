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
  /** The attendance profile in force, which names the shift. */
  profile?: any;
  /** The shift row that shift id resolves to. */
  shift?: any;
  /** The day's attendance row, which carries the punch. */
  attendance?: any;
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

  const timeline = {
    findProfileOn: jest.fn(async () => (options.profile === undefined ? null : options.profile)),
  };
  prisma.dailyAttendance = {
    findFirst: jest.fn(async () => (options.attendance === undefined ? null : options.attendance)),
  } as any;
  prisma.shiftPolicy = {
    findUnique: jest.fn(async () => (options.shift === undefined ? null : options.shift)),
  } as any;

  const service = new WorkdayReminderService(
    prisma,
    settings as any,
    eventLogger as any,
    tva as any,
    timeline as any,
    [channel] as any,
  );

  return {
    service, store, settings, eventLogger, channel, prisma, raw, claimStatements,
    now,
    /** Move the rig's clock. The service still takes its own `now` argument. */
    advanceTo,
    /** Run a pass AT a moment, so the claim filter and the service agree. */
    tickAt: (at: Date) => { advanceTo(at); return service.runDueReminders(at); },
  };
}
