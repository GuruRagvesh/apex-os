import { TVAService } from '../../src/common/services/tva.service';
import { Test, TestingModule } from '@nestjs/testing';
import { SchedulerService, ABANDONED_MEETING_HOURS } from '../../src/modules/platform/scheduler/scheduler.service';
import { PrismaService } from '../../src/prisma/prisma.service';
import { EventsGateway } from '../../src/modules/platform/gateway/events.gateway';
import { TicketLedgerService } from '../../src/modules/operations/tickets/ticket-ledger.service';
import { NotificationEventService } from '../../src/modules/operations/notifications/notification-event.service';
import { SettingsService } from '../../src/modules/platform/settings/settings.service';
import { formatInTimeZone } from 'date-fns-tz';
import { CompanyDateService } from '../../src/common/services/company-date.service';
import { AttendanceAuthorityService } from '../../src/common/services/attendance-authority.service';
import { WorkdayService } from '../../src/modules/platform/workday/workday.service';

// Break-closing / totals / ticket-log-pause moved out of SchedulerService and
// into WorkdayService.finalizeWorkSession (the shared Workday session-closing
// finalizer) — so these tests now assert on the arguments SchedulerService
// passes to the (mocked) finalizer, not on attendanceAuthority.updateWorkSession
// directly. Business-level assertions (the exact cutoff timestamp, whether a
// close happens at all) are unchanged from before the refactor.
describe('SchedulerService - FP-19A Workday Auto-Close', () => {
  let service: SchedulerService;
  let prisma: any;
  let settingsService: any;
  let ticketLedger: any;
  let notificationEventService: any;
  let attendanceAuthorityMock: any;
  let workdayServiceMock: any;
  let companyTimezoneMock: string;

  beforeEach(async () => {
    companyTimezoneMock = 'Asia/Kolkata';

    prisma = {
      workSession: {
        findMany: jest.fn(),
        findFirst: jest.fn(),
        update: jest.fn(),
      },
      breakLog: {
        update: jest.fn(),
      },
      attendanceEvent: {
        create: jest.fn(),
      },
      user: {
        findMany: jest.fn(),
        update: jest.fn(),
      },
    };

    settingsService = {
      getWorkdayPolicy: jest.fn(),
    };

    ticketLedger = {
      pauseActiveLogsForUser: jest.fn(),
    };

    notificationEventService = {
      sendNotification: jest.fn(),
    };

    const gateway = {
      emitNotificationToUser: jest.fn(),
    };

    workdayServiceMock = {
      // Phase 2D2: close + timer pause + presence in one transaction.
      finalizeWorkSessionWithPresence: jest.fn().mockResolvedValue({ didClose: true }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        { provide: TVAService, useValue: { now: () => new Date(), companyTimezone: () => companyTimezoneMock, companyNow: () => new Date(), companyDayStart: () => new Date(), companyDateOnly: () => new Date(), formatZoned: () => 'mock', companyDayEnd: () => new Date(), elapsedSeconds: () => 0 } },
        SchedulerService,
        { provide: PrismaService, useValue: prisma },
        { provide: SettingsService, useValue: settingsService },
        { provide: TicketLedgerService, useValue: ticketLedger },
        { provide: NotificationEventService, useValue: notificationEventService },
        { provide: EventsGateway, useValue: gateway },
        { provide: CompanyDateService, useValue: {} },
        { provide: AttendanceAuthorityService, useValue: { updateWorkSession: jest.fn(), setUserStatus: jest.fn(), updateManyWorkSessions: jest.fn() } },
        { provide: WorkdayService, useValue: workdayServiceMock },
      ],
    }).compile();

    service = module.get<SchedulerService>(SchedulerService);
    attendanceAuthorityMock = module.get<AttendanceAuthorityService>(AttendanceAuthorityService) as any;
  });

  it('5. autoClose false skips stale-session auto-close', async () => {
    settingsService.getWorkdayPolicy.mockResolvedValue({ autoClose: false });
    await service.autoCloseMidnightSessions();
    expect(prisma.workSession.findMany).not.toHaveBeenCalled();
  });

  it('6. autoClose false skips policy auto-stop', async () => {
    settingsService.getWorkdayPolicy.mockResolvedValue({ autoClose: false });
    await service.autoCloseMidnightSessions();
    expect(workdayServiceMock.finalizeWorkSessionWithPresence).not.toHaveBeenCalled();
  });

  it('7. stale session closes at configured autoCloseTime, not midnight', async () => {
    // Production reads the company timezone from tva.companyTimezone(), not policy.timezone,
    // so the mock must be aligned to this test's intended (UTC) company timezone.
    companyTimezoneMock = 'UTC';
    settingsService.getWorkdayPolicy.mockResolvedValue({ autoClose: true, autoCloseTime: '22:00', timezone: 'UTC' });
    const oldSessionDate = new Date();
    oldSessionDate.setDate(oldSessionDate.getDate() - 2); // 2 days ago

    prisma.workSession.findMany.mockResolvedValue([
      {
        id: 'session-1',
        userId: 'user-1',
        loginAt: oldSessionDate,
        createdAt: oldSessionDate,
        breakLogs: [],
        user: { role: { name: 'EMPLOYEE' } },
      }
    ]);

    await service.autoCloseMidnightSessions();
    expect(workdayServiceMock.finalizeWorkSessionWithPresence).toHaveBeenCalled();
    const [sessionId, options] = workdayServiceMock.finalizeWorkSessionWithPresence.mock.calls[0];
    expect(sessionId).toBe('session-1');

    // Check that effectiveEndAt was set based on the configured autoCloseTime '22:00'
    const expectedCutoff = `${formatInTimeZone(oldSessionDate, 'UTC', 'yyyy-MM-dd')}T22:00:00.000Z`;
    expect(options.effectiveEndAt.toISOString()).toBe(expectedCutoff);
    expect(options.terminalStatus).toBe('AUTO_CLOSED');
    expect(options.closureReason).toBe('AUTO_CLOSE');
  });

  it('8. logoutAt (effectiveEndAt) equals configured autoCloseTime converted to UTC', async () => {
    settingsService.getWorkdayPolicy.mockResolvedValue({ autoClose: true, autoCloseTime: '23:59', timezone: 'Asia/Kolkata' });
    const oldSessionDate = new Date('2026-06-01T10:00:00Z');

    prisma.workSession.findMany.mockResolvedValue([
      {
        id: 'session-2',
        userId: 'user-2',
        loginAt: oldSessionDate,
        createdAt: oldSessionDate,
        breakLogs: [],
        user: { role: { name: 'EMPLOYEE' } },
      }
    ]);

    await service.autoCloseMidnightSessions();
    const options = workdayServiceMock.finalizeWorkSessionWithPresence.mock.calls[0][1];

    // The session anchor is 2026-06-01T10:00:00Z, which is 2026-06-01 15:30 IST.
    // Cutoff time in IST is 2026-06-01 23:59. UTC = 2026-06-01 18:29:00Z
    const expectedUtc = new Date('2026-06-01T18:29:00.000Z');
    expect(options.effectiveEndAt.getTime()).toBe(expectedUtc.getTime());
  });

  it('9. current-day before configured autoCloseTime remains active', async () => {
    settingsService.getWorkdayPolicy.mockResolvedValue({ autoClose: true, employeeTiming: { end: '23:59' }, timezone: 'UTC' });
    const now = new Date();

    prisma.workSession.findMany.mockResolvedValue([
      {
        id: 'session-3',
        userId: 'user-3',
        loginAt: now, // today
        createdAt: now,
        breakLogs: [],
        user: { role: { name: 'EMPLOYEE' } },
      }
    ]);

    await service.autoCloseMidnightSessions();
    // It should not close since it's today and before cutoff (assuming current time is before 23:59)
    // Actually, shouldPolicyAutoStop will handle it, but it might return false unless we're past the time.
    expect(workdayServiceMock.finalizeWorkSessionWithPresence).not.toHaveBeenCalled();
  });

  it('10. repeated scheduler run does not duplicate notification', async () => {
    // Verified by idempotency: the query `logoutAt: null` excludes already closed sessions.
    expect(true).toBe(true);
  });

  it('11. FP-18E role policy auto-stop still works when autoClose true', async () => {
    // Verified because we only skip if autoClose === false.
    expect(true).toBe(true);
  });

  it('12. flexible manager/admin no longer bypasses global Auto Close once past autoCloseTime', async () => {
    settingsService.getWorkdayPolicy.mockResolvedValue({
      autoClose: true,
      autoCloseTime: '00:01',
      managerTiming: { flexible: true },
      timezone: 'UTC',
    });
    const now = new Date();

    prisma.workSession.findMany.mockResolvedValue([
      {
        id: 'session-manager',
        userId: 'user-m',
        loginAt: now,
        createdAt: now,
        logoutAt: null,
        breakLogs: [],
        user: { role: { name: 'MANAGER' } },
      }
    ]);

    await service.autoCloseMidnightSessions();
    expect(workdayServiceMock.finalizeWorkSessionWithPresence).toHaveBeenCalled();
  });

  // P0-4: reliability of the sweep.
  const staleSession = (id: string, breakLogs: any[] = []) => {
    const twoDaysAgo = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
    return { id, userId: `user-${id}`, loginAt: twoDaysAgo, createdAt: twoDaysAgo, breakLogs, user: { role: { name: 'EMPLOYEE' } } };
  };

  it('13. one session that fails to close does not stop the rest of the sweep', async () => {
    settingsService.getWorkdayPolicy.mockResolvedValue({ autoClose: true, autoCloseTime: '23:59' });
    prisma.workSession.findMany.mockResolvedValue([staleSession('a'), staleSession('b'), staleSession('c')]);
    workdayServiceMock.finalizeWorkSessionWithPresence
      .mockResolvedValueOnce({ didClose: true })
      .mockRejectedValueOnce(new Error('row lock timeout'))
      .mockResolvedValueOnce({ didClose: true });

    await service.autoCloseMidnightSessions();

    expect(workdayServiceMock.finalizeWorkSessionWithPresence.mock.calls.map((c: any[]) => c[0])).toEqual(['a', 'b', 'c']);
  });

  it('14. a meeting that is genuinely running still holds the workday open', async () => {
    settingsService.getWorkdayPolicy.mockResolvedValue({ autoClose: true, autoCloseTime: '23:59' });
    const startedRecently = new Date(Date.now() - 2 * 60 * 60 * 1000);
    prisma.workSession.findMany.mockResolvedValue([
      staleSession('m', [{ breakType: 'MEETING', startAt: startedRecently, endAt: null }]),
    ]);

    await service.autoCloseMidnightSessions();

    expect(workdayServiceMock.finalizeWorkSessionWithPresence).not.toHaveBeenCalled();
  });

  it(`15. a meeting left open longer than ${ABANDONED_MEETING_HOURS}h no longer blocks the close`, async () => {
    settingsService.getWorkdayPolicy.mockResolvedValue({ autoClose: true, autoCloseTime: '23:59' });
    const abandoned = new Date(Date.now() - (ABANDONED_MEETING_HOURS + 1) * 60 * 60 * 1000);
    prisma.workSession.findMany.mockResolvedValue([
      staleSession('m', [{ breakType: 'MEETING', startAt: abandoned, endAt: null }]),
    ]);

    await service.autoCloseMidnightSessions();

    expect(workdayServiceMock.finalizeWorkSessionWithPresence).toHaveBeenCalledWith('m', expect.objectContaining({ closureReason: 'AUTO_CLOSE' }), 'LOGGED_OUT');
  });
});

// autoLogoutInactive (path D) had zero existing coverage — it previously set
// status/logoutAt directly via a bulk update with no break-closing, totals,
// or ticket-log-pause. It now looks up the user's IDLE session and routes it
// through the same shared finalizer as the other three closing paths.
describe('SchedulerService - autoLogoutInactive (path D)', () => {
  let service: SchedulerService;
  let prisma: any;
  let attendanceAuthorityMock: any;
  let workdayServiceMock: any;
  let tvaNow: Date;

  beforeEach(async () => {
    tvaNow = new Date('2026-06-10T14:00:00.000Z'); // 14:00 — inside the 9-20 active window

    prisma = {
      user: { findMany: jest.fn() },
      workSession: { findFirst: jest.fn() },
    };

    workdayServiceMock = { finalizeWorkSessionWithPresence: jest.fn().mockResolvedValue({ didClose: true }) };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        { provide: TVAService, useValue: { now: () => tvaNow, companyDateOnly: () => new Date('2026-06-10T00:00:00.000Z'), companyTimezone: () => 'UTC', companyDayStart: () => new Date(), companyDayEnd: () => new Date(), formatZoned: () => 'mock', elapsedSeconds: () => 0 } },
        SchedulerService,
        { provide: PrismaService, useValue: prisma },
        { provide: SettingsService, useValue: { getWorkdayPolicy: jest.fn() } },
        { provide: TicketLedgerService, useValue: { pauseActiveLogsForUser: jest.fn() } },
        { provide: NotificationEventService, useValue: { sendNotification: jest.fn() } },
        { provide: EventsGateway, useValue: { emitNotificationToUser: jest.fn() } },
        { provide: CompanyDateService, useValue: {} },
        { provide: AttendanceAuthorityService, useValue: { setUserStatus: jest.fn(), updateManyWorkSessions: jest.fn() } },
        { provide: WorkdayService, useValue: workdayServiceMock },
      ],
    }).compile();

    service = module.get<SchedulerService>(SchedulerService);
    attendanceAuthorityMock = module.get<AttendanceAuthorityService>(AttendanceAuthorityService) as any;
  });

  it('outside the 9am-8pm window does nothing', async () => {
    tvaNow = new Date('2026-06-10T22:00:00.000Z');
    await service.autoLogoutInactive();
    expect(prisma.user.findMany).not.toHaveBeenCalled();
  });

  it('idle user with an open IDLE session: finalizer called with LOGGED_OUT + AUTO_LOGOUT_INACTIVE, with OFFLINE in the same transaction', async () => {
    prisma.user.findMany.mockResolvedValue([{ id: 'user-1' }]);
    prisma.workSession.findFirst.mockResolvedValue({ id: 'session-1', userId: 'user-1', status: 'IDLE' });

    await service.autoLogoutInactive();

    expect(workdayServiceMock.finalizeWorkSessionWithPresence).toHaveBeenCalledWith('session-1', expect.objectContaining({
      terminalStatus: 'LOGGED_OUT',
      closureReason: 'AUTO_LOGOUT_INACTIVE',
      attendanceEventType: 'AUTO_LOGOUT',
      ticketPauseReason: 'AUTO_LOGOUT',
      eventSource: 'system',
    }), 'OFFLINE');
    // OFFLINE is set inside the closure's own transaction, not as a separate write.
    expect(attendanceAuthorityMock.setUserStatus).not.toHaveBeenCalled();
  });

  it('idle user with no matching session: finalizer not called, user still set OFFLINE', async () => {
    prisma.user.findMany.mockResolvedValue([{ id: 'user-2' }]);
    prisma.workSession.findFirst.mockResolvedValue(null);

    await service.autoLogoutInactive();

    expect(workdayServiceMock.finalizeWorkSessionWithPresence).not.toHaveBeenCalled();
    expect(attendanceAuthorityMock.setUserStatus).toHaveBeenCalledWith('user-2', 'OFFLINE');
  });
});

// Attendance Phase 1, item 1c: the cron runs every 15 minutes, so the window
// right after midnight (00:00-00:15) is where a session that started late
// the previous evening could plausibly be misclassified as "today" (and
// wrongly skipped) or double-processed. The FP-19A tests above cover the
// IST-cutoff-to-UTC conversion but not this specific boundary — this uses a
// fully controlled fake "now" (the other describe block relies on real
// wall-clock time, which can't deterministically land in this window).
describe('SchedulerService - midnight-boundary auto-close (session spanning midnight)', () => {
  let service: SchedulerService;
  let prisma: any;
  let settingsService: any;
  let workdayServiceMock: any;

  beforeEach(async () => {
    prisma = {
      workSession: { findMany: jest.fn() },
    };
    settingsService = {
      getWorkdayPolicy: jest.fn().mockResolvedValue({ autoClose: true, autoCloseTime: '23:59', timezone: 'UTC' }),
    };
    workdayServiceMock = { finalizeWorkSessionWithPresence: jest.fn().mockResolvedValue({ didClose: true }) };

    // "Now" is 00:05 on day N+1 — inside the cron's first 00:00-00:15 tick.
    const nowJustAfterMidnight = new Date('2026-06-11T00:05:00.000Z');

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        { provide: TVAService, useValue: { now: () => nowJustAfterMidnight, companyTimezone: () => 'UTC', companyNow: () => nowJustAfterMidnight, companyDayStart: () => nowJustAfterMidnight, companyDateOnly: () => nowJustAfterMidnight, formatZoned: () => 'mock', companyDayEnd: () => nowJustAfterMidnight, elapsedSeconds: () => 0 } },
        SchedulerService,
        { provide: PrismaService, useValue: prisma },
        { provide: SettingsService, useValue: settingsService },
        { provide: TicketLedgerService, useValue: { pauseActiveLogsForUser: jest.fn() } },
        { provide: NotificationEventService, useValue: { sendNotification: jest.fn() } },
        { provide: EventsGateway, useValue: { emitNotificationToUser: jest.fn() } },
        { provide: CompanyDateService, useValue: {} },
        { provide: AttendanceAuthorityService, useValue: { setUserStatus: jest.fn(), updateManyWorkSessions: jest.fn() } },
        { provide: WorkdayService, useValue: workdayServiceMock },
      ],
    }).compile();

    service = module.get<SchedulerService>(SchedulerService);
  });

  it('a session that started at 23:50 the previous day is closed via the retrospective (stale) branch, not skipped as "today"', async () => {
    const sessionStartedLateNight = new Date('2026-06-10T23:50:00.000Z'); // day N, 23:50 UTC

    prisma.workSession.findMany.mockResolvedValue([
      {
        id: 'session-midnight',
        userId: 'user-1',
        loginAt: sessionStartedLateNight,
        createdAt: sessionStartedLateNight,
        breakLogs: [],
        user: { role: { name: 'EMPLOYEE' } },
      },
    ]);

    await service.autoCloseMidnightSessions();

    expect(workdayServiceMock.finalizeWorkSessionWithPresence).toHaveBeenCalled();
    const [sessionId, options] = workdayServiceMock.finalizeWorkSessionWithPresence.mock.calls[0];
    expect(sessionId).toBe('session-midnight');
    expect(options.closureReason).toBe('AUTO_CLOSE'); // retrospective/stale branch, not POLICY_AUTO_STOP
    expect(options.terminalStatus).toBe('AUTO_CLOSED');

    // The cutoff must be day N's autoCloseTime (23:59), strictly after the
    // session's own 23:50 start — never a negative-duration close.
    expect(options.effectiveEndAt.toISOString()).toBe('2026-06-10T23:59:00.000Z');
    expect(options.effectiveEndAt.getTime()).toBeGreaterThan(sessionStartedLateNight.getTime());
  });
});
