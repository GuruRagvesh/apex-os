-- Attendance and leave rules, the leave ledger, and what HR confirmed about
-- its sheets. Additive only: with no row in attendance_rule_versions, every
-- calculation stays exactly as it was.
-- CreateEnum
CREATE TYPE "DayDecidedBy" AS ENUM ('CORRECTION', 'IMPORT', 'LEAVE', 'LIVE', 'AUTO');

-- CreateEnum
CREATE TYPE "LeaveLedgerKind" AS ENUM ('CREDIT', 'LAPSED', 'USED', 'LWP', 'ADJUSTMENT');

-- CreateEnum
CREATE TYPE "LeavePool" AS ENUM ('CASUAL', 'EMERGENCY', 'MONTHLY');

-- AlterEnum
ALTER TYPE "AttendanceImportStatus" ADD VALUE 'UNDONE';

-- AlterEnum
ALTER TYPE "AttendanceImportRowState" ADD VALUE 'UNDONE';

-- AlterTable
ALTER TABLE "daily_attendance" ADD COLUMN     "cutDetail" JSONB,
ADD COLUMN     "cutLeaveEligible" BOOLEAN,
ADD COLUMN     "cutUnits" INTEGER,
ADD COLUMN     "decidedBy" "DayDecidedBy",
ADD COLUMN     "halfDaySession" "HalfDaySession",
ADD COLUMN     "leaveType" "LeaveType",
ADD COLUMN     "ruleVersionId" TEXT;

-- AlterTable
ALTER TABLE "attendance_regularizations" ADD COLUMN     "proposedHalfDay" "HalfDaySession",
ADD COLUMN     "proposedLeaveType" "LeaveType";

-- CreateTable
CREATE TABLE "attendance_rule_versions" (
    "id" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "effectiveFrom" DATE NOT NULL,
    "rules" JSONB NOT NULL,
    "reason" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdByName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "attendance_rule_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "leave_ledger_entries" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "financialYear" INTEGER NOT NULL,
    "entryDate" DATE NOT NULL,
    "kind" "LeaveLedgerKind" NOT NULL,
    "pool" "LeavePool",
    "units" INTEGER NOT NULL,
    "lineKey" TEXT NOT NULL,
    "dailyAttendanceId" TEXT,
    "leaveRequestId" TEXT,
    "ruleVersionId" TEXT,
    "reason" TEXT,
    "actorId" TEXT,
    "actorName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reversedAt" TIMESTAMP(3),
    "reversedReason" TEXT,

    CONSTRAINT "leave_ledger_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attendance_code_maps" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "meaning" TEXT NOT NULL,
    "leaveType" "LeaveType",
    "savedById" TEXT NOT NULL,
    "savedByName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "attendance_code_maps_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attendance_import_layouts" (
    "id" TEXT NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "columns" JSONB NOT NULL,
    "savedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "attendance_import_layouts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attendance_person_aliases" (
    "id" TEXT NOT NULL,
    "alias" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "confirmedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "attendance_person_aliases_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "attendance_rule_versions_version_key" ON "attendance_rule_versions"("version");

-- CreateIndex
CREATE INDEX "attendance_rule_versions_effectiveFrom_idx" ON "attendance_rule_versions"("effectiveFrom");

-- CreateIndex
CREATE INDEX "leave_ledger_entries_userId_financialYear_reversedAt_idx" ON "leave_ledger_entries"("userId", "financialYear", "reversedAt");

-- CreateIndex
CREATE INDEX "leave_ledger_entries_dailyAttendanceId_idx" ON "leave_ledger_entries"("dailyAttendanceId");

-- CreateIndex
CREATE UNIQUE INDEX "attendance_code_maps_code_key" ON "attendance_code_maps"("code");

-- CreateIndex
CREATE UNIQUE INDEX "attendance_import_layouts_fingerprint_key" ON "attendance_import_layouts"("fingerprint");

-- CreateIndex
CREATE UNIQUE INDEX "attendance_person_aliases_alias_key" ON "attendance_person_aliases"("alias");

-- CreateIndex
CREATE INDEX "attendance_person_aliases_userId_idx" ON "attendance_person_aliases"("userId");

-- AddForeignKey
ALTER TABLE "attendance_person_aliases" ADD CONSTRAINT "attendance_person_aliases_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- One live line per subject. Reversed lines stay as the history. (Partial, so it is not in schema.prisma.)
CREATE UNIQUE INDEX "leave_ledger_entries_live_line_key" ON "leave_ledger_entries"("userId", "financialYear", "lineKey") WHERE "reversedAt" IS NULL;
