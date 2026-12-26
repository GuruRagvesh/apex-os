import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ConfigModule } from '@nestjs/config';
import { ThrottlerModule, ThrottlerGuard } from '@nestjs/throttler';
import { ScheduleModule } from '@nestjs/schedule';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { PrismaModule } from './prisma/prisma.module';
import { CommonModule } from './common/common.module';

// ── 🔐 Core ───────────────────────────────────────────────────────────────────
import { AuthModule } from './modules/core/auth/auth.module';
import { UsersModule } from './modules/core/users/users.module';
import { TransitionsModule } from './modules/core/users/transitions/transitions.module';
import { RolesModule } from './modules/core/roles/roles.module';
import { DepartmentsModule } from './modules/core/departments/departments.module';
import { HierarchyModule } from './modules/core/hierarchy/hierarchy.module';

// ── 🎫 Operations ─────────────────────────────────────────────────────────────
import { TicketsModule } from './modules/operations/tickets/tickets.module';
import { ProjectsModule } from './modules/operations/projects/projects.module';
import { CommentsModule } from './modules/operations/comments/comments.module';
import { LeaveModule } from './modules/operations/leave/leave.module';
import { NotificationsModule } from './modules/operations/notifications/notifications.module';
import { TeamModule } from './modules/operations/team/team.module';
import { AssetsModule } from './modules/operations/assets/assets.module';

// ── 🤖 AI ─────────────────────────────────────────────────────────────────────
import { AiModule } from './modules/ai/ai.module';

// ── 💼 Business ───────────────────────────────────────────────────────────────
import { SalesCrmModule } from './modules/business/sales-crm/sales-crm.module';
import { SalesCrmProductivityTimelineModule } from './modules/business/sales-crm/dashboard/sales-crm-productivity-timeline.module';

// ── 🚀 Platform ───────────────────────────────────────────────────────────────
import { DashboardModule } from './modules/platform/dashboard/dashboard.module';
import { GatewayModule } from './modules/platform/gateway/gateway.module';
import { EmailModule } from './modules/platform/email/email.module';
import { HealthModule } from './modules/platform/health/health.module';
import { AutomationModule } from './modules/platform/automation/automation.module';
import { SettingsModule } from './modules/platform/settings/settings.module';
import { SchedulerModule } from './modules/platform/scheduler/scheduler.module';
import { TaskTypesModule } from './modules/platform/task-types/task-types.module';
import { WorkdayModule } from './modules/platform/workday/workday.module';
import { UserLifecycleModule } from './modules/core/users/lifecycle/user-lifecycle.module';
import { PunchEvidenceModule } from './modules/platform/attendance/punch/punch-evidence.module';
import { DailyAttendanceModule } from './modules/platform/attendance/evaluation/daily-attendance.module';
import { MyAttendanceV2Module } from './modules/platform/attendance/v2/my-attendance-v2.module';
import { RegularizationModule } from './modules/platform/attendance/regularization/regularization.module';
import { AttendanceActivityModule } from './modules/platform/attendance/activity/attendance-activity.module';
import { PayrollReportModule } from './modules/platform/attendance/reports/payroll-report.module';
import { AttendanceConsoleModule } from './modules/platform/attendance/console/attendance-console.module';
import { RulesAdminModule } from './modules/platform/attendance/rules/rules-admin.module';
import { AttendanceImportModule } from './modules/platform/attendance/import/attendance-import.module';
import { AttendanceRecoveryModule } from './modules/platform/attendance/recovery/recovery.module';
import { AttendanceExceptionModule } from './modules/platform/attendance/exceptions/attendance-exception.module';
import { AttendanceProcessingModule } from './modules/platform/attendance/processing/attendance-processing.module';
import { EventsModule } from './modules/platform/events/events.module';
import { ReviewQueueModule } from './modules/platform/review-queue/review-queue.module';
import { CelebrationsModule } from './modules/platform/celebrations/celebrations.module';
import { InsightsModule } from './modules/platform/insights/insights.module';
import { FeatureFlagsModule } from './modules/platform/feature-flags/feature-flags.module';
import { HrAnalyticsModule } from './modules/platform/hr-analytics/hr-analytics.module';
import { WorkAnalyticsModule } from './modules/platform/work-analytics/work-analytics.module';

import { AppThrottlerGuard } from './shared/guards/app-throttler.guard';

const isTest = process.env.NODE_ENV === 'test';

@Module({
  providers: [
    // Apply rate limiting globally: 100 requests per 60 s per IP.
    // Individual controllers can override with @Throttle() or @SkipThrottle().
    ...(isTest ? [] : [{ provide: APP_GUARD, useClass: AppThrottlerGuard }]),
  ],
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    ScheduleModule.forRoot(),
    ThrottlerModule.forRoot([{ ttl: 60000, limit: isTest ? 10000 : 100 }]),
    EventEmitterModule.forRoot(),
    PrismaModule,
    CommonModule,
    // 🔐 Core
    AuthModule,
    UsersModule,
    TransitionsModule,
    RolesModule,
    DepartmentsModule,
    HierarchyModule,
    // 🎫 Operations
    TicketsModule,
    ProjectsModule,
    CommentsModule,
    LeaveModule,
    NotificationsModule,
    TeamModule,
    AssetsModule,
    // 🤖 AI
    AiModule,
    // 💼 Business
    SalesCrmModule,
    SalesCrmProductivityTimelineModule,
    // 🚀 Platform
    DashboardModule,
    GatewayModule,
    EmailModule,
    HealthModule,
    AutomationModule,
    SettingsModule,
    SchedulerModule,
    TaskTypesModule,
    WorkdayModule,
    UserLifecycleModule,
    PunchEvidenceModule,
    DailyAttendanceModule,
    MyAttendanceV2Module,
    RegularizationModule,
    AttendanceActivityModule,
    PayrollReportModule,
    AttendanceConsoleModule,
    // Before the import module: both sit under /attendance.
    RulesAdminModule,
    AttendanceImportModule,
    // Read-only Data Health (Phase 2A). No jobs, no writes; recovery is flagged off by default.
    AttendanceRecoveryModule,
    AttendanceProcessingModule,
    AttendanceExceptionModule,
    EventsModule,
    ReviewQueueModule,
    CelebrationsModule,
    InsightsModule,
    FeatureFlagsModule,
    HrAnalyticsModule,
    WorkAnalyticsModule,
  ],
})
export class AppModule {}
