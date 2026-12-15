-- HR's answer for absent working days after the last imported data:
-- marked as leave (an approved leave request is added) or kept absent.
CREATE TYPE "AbsentDayDecision" AS ENUM ('LEAVE', 'ABSENT');

CREATE TABLE "absent_day_checks" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "businessDate" DATE NOT NULL,
    "decision" "AbsentDayDecision" NOT NULL,
    "leaveRequestId" TEXT,
    "leaveType" "LeaveType",
    "paidDays" DOUBLE PRECISION,
    "unpaidDays" DOUBLE PRECISION,
    "note" TEXT,
    "actorId" TEXT NOT NULL,
    "actorName" TEXT NOT NULL,
    "decidedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "absent_day_checks_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "absent_day_checks_userId_businessDate_key" ON "absent_day_checks"("userId", "businessDate");
CREATE INDEX "absent_day_checks_businessDate_idx" ON "absent_day_checks"("businessDate");
