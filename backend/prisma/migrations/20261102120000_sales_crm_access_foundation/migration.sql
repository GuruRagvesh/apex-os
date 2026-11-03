-- Sales CRM Phase 0B: access foundation.
-- Purely additive: new enums and tables, plus one Department column that
-- defaults to false. No row is updated and no department is flagged here.

-- CreateEnum
CREATE TYPE "SalesCrmFunction" AS ENUM ('CLIENT_MEETING', 'DEAL_CLOSING', 'DELIVERY_OPERATION', 'FOLLOW_UP', 'LEADERSHIP', 'PRE_SALES', 'SALES', 'SOURCING', 'SYSTEM_ADMINISTRATION');

-- CreateEnum
CREATE TYPE "SalesCrmAccessMode" AS ENUM ('DERIVED', 'GRANT', 'DENY');

-- CreateEnum
CREATE TYPE "SalesCrmScopeLevel" AS ENUM ('COMPANY', 'DEPARTMENT', 'TEAM', 'OWN');

-- CreateEnum
CREATE TYPE "SalesCrmAccessEndCause" AS ENUM ('MANUAL', 'EXPIRED', 'ARCHIVED', 'EXITED', 'REHIRED');

-- CreateEnum
CREATE TYPE "SalesCrmOverrideEffect" AS ENUM ('ALLOW', 'DENY');

-- CreateEnum
CREATE TYPE "SalesCrmAccessRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED');

-- AlterTable
ALTER TABLE "departments" ADD COLUMN     "salesCrmDefaultAccess" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "sales_crm_access_profiles" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "mode" "SalesCrmAccessMode" NOT NULL DEFAULT 'DERIVED',
    "startsAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),
    "scopeLevel" "SalesCrmScopeLevel",
    "reason" TEXT,
    "endedAt" TIMESTAMP(3),
    "endedCause" "SalesCrmAccessEndCause",
    "endedById" TEXT,
    "employmentPeriodId" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdById" TEXT NOT NULL,
    "updatedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sales_crm_access_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_crm_access_functions" (
    "id" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "function" "SalesCrmFunction" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sales_crm_access_functions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_crm_scope_departments" (
    "id" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "departmentId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sales_crm_scope_departments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_crm_scope_teams" (
    "id" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "teamId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sales_crm_scope_teams_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_crm_action_overrides" (
    "id" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "effect" "SalesCrmOverrideEffect" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sales_crm_action_overrides_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_crm_access_audits" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "actorId" TEXT,
    "action" TEXT NOT NULL,
    "before" JSONB,
    "after" JSONB,
    "reason" TEXT,
    "requestId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sales_crm_access_audits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_crm_access_requests" (
    "id" TEXT NOT NULL,
    "targetUserId" TEXT NOT NULL,
    "requestedById" TEXT NOT NULL,
    "requestedMode" "SalesCrmAccessMode" NOT NULL,
    "requestedFunctions" "SalesCrmFunction"[],
    "requestedScopeLevel" "SalesCrmScopeLevel",
    "requestedStartsAt" TIMESTAMP(3),
    "requestedExpiresAt" TIMESTAMP(3),
    "reason" TEXT NOT NULL,
    "currentSnapshot" JSONB NOT NULL,
    "proposedSnapshot" JSONB NOT NULL,
    "status" "SalesCrmAccessRequestStatus" NOT NULL DEFAULT 'PENDING',
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decisionReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sales_crm_access_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_crm_access_request_departments" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "departmentId" TEXT NOT NULL,

    CONSTRAINT "sales_crm_access_request_departments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_crm_access_request_teams" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "teamId" TEXT NOT NULL,

    CONSTRAINT "sales_crm_access_request_teams_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "sales_crm_access_profiles_userId_key" ON "sales_crm_access_profiles"("userId");

-- CreateIndex
CREATE INDEX "sales_crm_access_profiles_mode_idx" ON "sales_crm_access_profiles"("mode");

-- CreateIndex
CREATE INDEX "sales_crm_access_profiles_employmentPeriodId_idx" ON "sales_crm_access_profiles"("employmentPeriodId");

-- CreateIndex
CREATE UNIQUE INDEX "sales_crm_access_functions_profileId_function_key" ON "sales_crm_access_functions"("profileId", "function");

-- CreateIndex
CREATE INDEX "sales_crm_scope_departments_departmentId_idx" ON "sales_crm_scope_departments"("departmentId");

-- CreateIndex
CREATE UNIQUE INDEX "sales_crm_scope_departments_profileId_departmentId_key" ON "sales_crm_scope_departments"("profileId", "departmentId");

-- CreateIndex
CREATE INDEX "sales_crm_scope_teams_teamId_idx" ON "sales_crm_scope_teams"("teamId");

-- CreateIndex
CREATE UNIQUE INDEX "sales_crm_scope_teams_profileId_teamId_key" ON "sales_crm_scope_teams"("profileId", "teamId");

-- CreateIndex
CREATE UNIQUE INDEX "sales_crm_action_overrides_profileId_action_key" ON "sales_crm_action_overrides"("profileId", "action");

-- CreateIndex
CREATE INDEX "sales_crm_access_audits_userId_createdAt_idx" ON "sales_crm_access_audits"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "sales_crm_access_audits_requestId_idx" ON "sales_crm_access_audits"("requestId");

-- CreateIndex
CREATE INDEX "sales_crm_access_requests_targetUserId_status_idx" ON "sales_crm_access_requests"("targetUserId", "status");

-- CreateIndex
CREATE INDEX "sales_crm_access_requests_status_createdAt_idx" ON "sales_crm_access_requests"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "sales_crm_access_request_departments_requestId_departmentId_key" ON "sales_crm_access_request_departments"("requestId", "departmentId");

-- CreateIndex
CREATE UNIQUE INDEX "sales_crm_access_request_teams_requestId_teamId_key" ON "sales_crm_access_request_teams"("requestId", "teamId");

-- AddForeignKey
ALTER TABLE "sales_crm_access_profiles" ADD CONSTRAINT "sales_crm_access_profiles_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_access_profiles" ADD CONSTRAINT "sales_crm_access_profiles_employmentPeriodId_fkey" FOREIGN KEY ("employmentPeriodId") REFERENCES "employment_periods"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_access_functions" ADD CONSTRAINT "sales_crm_access_functions_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "sales_crm_access_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_scope_departments" ADD CONSTRAINT "sales_crm_scope_departments_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "sales_crm_access_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_scope_departments" ADD CONSTRAINT "sales_crm_scope_departments_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "departments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_scope_teams" ADD CONSTRAINT "sales_crm_scope_teams_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "sales_crm_access_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_scope_teams" ADD CONSTRAINT "sales_crm_scope_teams_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "teams"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_action_overrides" ADD CONSTRAINT "sales_crm_action_overrides_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "sales_crm_access_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_access_request_departments" ADD CONSTRAINT "sales_crm_access_request_departments_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "sales_crm_access_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_access_request_departments" ADD CONSTRAINT "sales_crm_access_request_departments_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "departments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_access_request_teams" ADD CONSTRAINT "sales_crm_access_request_teams_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "sales_crm_access_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_access_request_teams" ADD CONSTRAINT "sales_crm_access_request_teams_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "teams"("id") ON DELETE CASCADE ON UPDATE CASCADE;

