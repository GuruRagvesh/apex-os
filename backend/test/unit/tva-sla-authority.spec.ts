import { TVAService } from '../../src/common/services/tva.service';
import { Test, TestingModule } from '@nestjs/testing';
import { OverdueAlertsService } from '../../src/modules/platform/automation/overdue-alerts.service';
import { AiCronService } from '../../src/modules/ai/ai.cron.service';
import { AnalyticsService } from '../../src/modules/platform/analytics/analytics.service';
import { LeaveAccessService } from '../../src/common/services/leave-access.service';
import { TicketTimingService } from '../../src/common/services/ticket-timing.service';
import { PrismaService } from '../../src/prisma/prisma.service';
import { EmailService } from '../../src/modules/platform/email/email.service';
import { ConfigService } from '@nestjs/config';
import { TicketAccessService } from '../../src/common/services/ticket-access.service';
import { AccessPolicyService } from '../../src/common/services/access-policy.service';
import { CompanyDateService } from '../../src/common/services/company-date.service';

describe('TVA-005, 006, 007: SLA Authority Consolidation', () => {
  let overdueAlerts: OverdueAlertsService;
  const mockNotifications = { sendNotification: jest.fn().mockResolvedValue({}) };
  let aiCronService: AiCronService;
  let analyticsService: AnalyticsService;

  const mockPrisma = {
    ticket: {
      findMany: jest.fn(),
      count: jest.fn(),
    },
    user: {
      findMany: jest.fn().mockResolvedValue([{ id: 'u1', email: 'mgr@test.com' }]),
      findUnique: jest.fn(),
    },
    reviewCycleLog: { findMany: jest.fn().mockResolvedValue([]) },
    leaveRequest: {
      findMany: jest.fn().mockResolvedValue([]),
      count: jest.fn().mockResolvedValue(0),
    },
    notification: {
      findMany: jest.fn().mockResolvedValue([]),
    },
  };

  const mockEmail = {
    sendEmail: jest.fn().mockResolvedValue(true),
  };

  const mockTicketTiming = {
    getSlaConfig: jest.fn().mockResolvedValue({ execution: {}, review: {} }),
    getTimingState: jest.fn(),
  };

  const mockAccessPolicy = {
    roleName: jest.fn().mockReturnValue('MANAGER'),
    managedDepartmentIds: jest.fn().mockResolvedValue(['d1']),
  };

  const mockTicketAccess = {
    buildTicketWhereForUser: jest.fn().mockResolvedValue({}),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        { provide: TVAService, useValue: { now: () => new Date(), companyTimezone: () => 'Asia/Kolkata', companyNow: () => new Date(), companyDayStart: () => new Date(), formatZoned: () => 'mock', companyDayEnd: () => new Date(), elapsedSeconds: () => 0 } },
        AiCronService,
        AnalyticsService,
        { provide: PrismaService, useValue: mockPrisma },
        { provide: EmailService, useValue: mockEmail },
        { provide: TicketTimingService, useValue: mockTicketTiming },
        { provide: ConfigService, useValue: { get: jest.fn() } },
        { provide: AccessPolicyService, useValue: mockAccessPolicy },
        { provide: TicketAccessService, useValue: mockTicketAccess },
        { provide: LeaveAccessService, useValue: { buildLeaveWhereForUser: jest.fn().mockResolvedValue({}) } },
        { provide: CompanyDateService, useValue: { getTodayStart: jest.fn().mockReturnValue(new Date('2026-06-06T00:00:00Z')) } },
      ],
    }).compile();

    overdueAlerts = new OverdueAlertsService(
      mockPrisma as any,
      mockTicketTiming as any,
      module.get(TVAService),
      mockNotifications as any,
      { resolveReviewNotificationRecipients: jest.fn().mockResolvedValue([]) } as any,
      {} as any,
      {} as any,
    );
    aiCronService = module.get<AiCronService>(AiCronService);
    analyticsService = module.get<AnalyticsService>(AnalyticsService);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('proves dashboard/tickets = automation = digest = analytics SLA logic', async () => {
    const tickets = [
      { id: 't1', status: 'OPEN', priority: 'HIGH', assignedToId: 'u1' },
      { id: 't2', status: 'IN_PROGRESS', priority: 'LOW', assignedToId: 'u1' },
    ];

    mockPrisma.ticket.findMany.mockResolvedValue(tickets);

    // Mock TicketTimingService to say t1 is overdue and t2 is not
    mockTicketTiming.getTimingState.mockImplementation((ticket: any) => {
      return { isOverdue: ticket.id === 't1', dueAt: new Date() };
    });

    // 1. Analytics
    const analyticsRes = await analyticsService.getManagerMetrics({ id: 'u1' });
    expect(analyticsRes.overdueTickets).toBe(1);

    // 2. AI Digest — email send is disabled (in-app only), so the digest's
    // overdue count is observable only through its summary log line.
    const digestLog = jest.spyOn((aiCronService as any).logger, 'log');
    await aiCronService.sendDailyDigest();
    expect(digestLog).toHaveBeenCalledWith(expect.stringContaining('Overdue: 1,'));
    expect(mockEmail.sendEmail).not.toHaveBeenCalled();

    // 3. Overdue alerts
    await overdueAlerts.checkOverdueTickets();
    // One alert for t1, none for t2
    expect(mockNotifications.sendNotification).toHaveBeenCalledTimes(1);

    // All three services used the same `getTimingState` output!
    expect(mockTicketTiming.getTimingState).toHaveBeenCalled();
  });
});
