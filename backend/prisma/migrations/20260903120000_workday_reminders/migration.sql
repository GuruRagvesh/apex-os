-- Workday reminders: the server's durable record of a nudge it owes somebody.
--
-- WHAT THIS IS NOT
--
-- It is not an attendance input. Nothing in this table is read when attendance
-- is calculated. A reminder does not change presence, does not change the
-- permitted break allowance, and does not change punch truth. Snoozing a break
-- reminder grants no extra break; it postpones a notification.
--
-- DELIVERY IS AT-LEAST-ONCE, DELIBERATELY
--
-- One logical reminder row, re-emitted if an attempt is ambiguous, deduplicated
-- by the client on the reminder id. A crash between emitting and recording SENT
-- must not swallow an alarm: an employee who hears nothing is the failure this
-- feature exists to prevent, and hearing the same reminder refreshed is not.
--
-- Additive only: three enums, one table, five indexes, two CHECK constraints,
-- three foreign keys. Nothing existing is altered or dropped.

-- CreateEnum
CREATE TYPE "WorkdayReminderType" AS ENUM ('BREAK_RESUME', 'WORKDAY_END');

-- CreateEnum
-- DELIVERING is what makes at-least-once possible: a claim that goes stale is
-- reclaimable, so an interrupted attempt is retried rather than lost.
CREATE TYPE "WorkdayReminderStatus" AS ENUM ('SCHEDULED', 'SNOOZED', 'DELIVERING', 'SENT', 'ACKNOWLEDGED', 'CANCELLED', 'EXPIRED');

-- CreateEnum
--
-- WHAT the employee did, not merely that they responded. "Stopped the alarm and
-- stayed on break" and "resumed work" are different facts about a person's day,
-- and a boolean acknowledgement would lose exactly the distinction worth having.
CREATE TYPE "WorkdayReminderAction" AS ENUM ('RESUME_WORK', 'SNOOZE', 'STOP_ALARM', 'END_WORKDAY', 'DISMISS');

-- CreateTable
CREATE TABLE "workday_reminders" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "workSessionId" TEXT NOT NULL,
    "breakLogId" TEXT,
    "type" "WorkdayReminderType" NOT NULL,
    "dueAt" TIMESTAMP(3) NOT NULL,
    "status" "WorkdayReminderStatus" NOT NULL DEFAULT 'SCHEDULED',
    -- EXPLICIT snoozes the employee asked for.
    "snoozeCount" INTEGER NOT NULL DEFAULT 0,
    -- Snapshotted at creation. HR lowering the company limit mid-break must not
    -- change the deal an already-running reminder started with.
    "maxSnoozes" INTEGER NOT NULL DEFAULT 6,
    -- AUTOMATIC rings delivered in the CURRENT cycle, reset to zero by a snooze.
    --
    -- A SEPARATE COUNTER, not a reuse of snoozeCount. Overloading one column
    -- would make an employee who ignored three rings indistinguishable from one
    -- who deliberately postponed three times, and would silently consume their
    -- snooze allowance every time the system rang by itself.
    "ringAttempt" INTEGER NOT NULL DEFAULT 0,
    "maxRingAttempts" INTEGER NOT NULL DEFAULT 3,
    "deliveryClaimId" TEXT,
    "deliveryClaimedAt" TIMESTAMP(3),
    "deliveryAttemptCount" INTEGER NOT NULL DEFAULT 0,
    "soundKey" TEXT NOT NULL,
    "firstSentAt" TIMESTAMP(3),
    "lastSentAt" TIMESTAMP(3),
    "acknowledgedAt" TIMESTAMP(3),
    "action" "WorkdayReminderAction",
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "workday_reminders_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
--
-- The scheduler's only query: everything due and not yet resolved. This is read
-- once a minute forever, so it is the one index that has to be right.
CREATE INDEX "workday_reminders_status_dueAt_idx" ON "workday_reminders"("status", "dueAt");

-- CreateIndex
-- For "what does this employee currently owe a response to".
CREATE INDEX "workday_reminders_userId_status_idx" ON "workday_reminders"("userId", "status");

-- AddForeignKey
--
-- CASCADE on all three, deliberately. A reminder is operational delivery state
-- and is meaningless without the session it belongs to; the durable record of
-- what somebody actually did lives in the event log. Choosing RESTRICT here
-- would only add another blocker to employee deletion for no gain.
ALTER TABLE "workday_reminders" ADD CONSTRAINT "workday_reminders_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workday_reminders" ADD CONSTRAINT "workday_reminders_workSessionId_fkey" FOREIGN KEY ("workSessionId") REFERENCES "work_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workday_reminders" ADD CONSTRAINT "workday_reminders_breakLogId_fkey" FOREIGN KEY ("breakLogId") REFERENCES "break_logs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ─────────────────────────────────────────────────────────────────────────────
-- THE INVARIANTS THAT ARE NOT IN schema.prisma
--
-- Prisma can express neither a partial index nor a CHECK constraint, so these
-- are written by hand and are invisible to the Prisma model. They are the
-- strongest protection in this design, and they live here rather than in
-- application code because every one of them is a rule that two racing devices,
-- or two backend instances, are best placed to break.
--
-- Anyone regenerating this migration from the datamodel will lose all four.
-- That is the cost of the guarantee, and it is worth paying.
-- ─────────────────────────────────────────────────────────────────────────────

-- ONE BREAK REMINDER PER BREAK, EVER.
--
-- Not merely one ACTIVE reminder: one lifecycle. Snoozing moves the existing
-- row forward rather than creating another, and stopping or cancelling must
-- never let a second lifecycle appear for the same break. Scoped to rows that
-- have a break: WORKDAY_END rows carry NULL here and do not collide, since
-- PostgreSQL permits many NULLs in a unique index.
CREATE UNIQUE INDEX "workday_reminders_one_per_break_key"
  ON "workday_reminders" ("breakLogId")
  WHERE "breakLogId" IS NOT NULL;

-- ONE END-OF-DAY REMINDER PER WORKDAY, EVER.
--
-- "Send once" is the product rule, and this makes it a fact about the database
-- rather than a property of the scheduler being careful. A second attempt to
-- schedule one fails loudly instead of quietly delivering a second alarm.
CREATE UNIQUE INDEX "workday_reminders_one_end_per_session_key"
  ON "workday_reminders" ("workSessionId")
  WHERE "type" = 'WORKDAY_END';

-- A SNOOZE COUNT CANNOT GO BACKWARDS PAST ZERO.
--
-- Cheap, and it turns an arithmetic slip into a refused write rather than a
-- reminder that believes it has snoozes remaining when it does not.
ALTER TABLE "workday_reminders"
  ADD CONSTRAINT "workday_reminders_snooze_count_non_negative"
  CHECK ("snoozeCount" >= 0);

-- AND NEITHER CAN A RING COUNT, NOR MAY IT EXCEED ITS OWN CYCLE LIMIT.
--
-- The limit is what stops the cycle. A row that has rung more times than its
-- snapshotted maximum is a scheduler that has lost count, and the cheapest
-- place to notice that is the write that would have recorded the fourth ring of
-- a three-ring cycle -- not a month later, from an employee complaining that an
-- alarm would not stop.
ALTER TABLE "workday_reminders"
  ADD CONSTRAINT "workday_reminders_ring_attempt_within_cycle"
  CHECK ("ringAttempt" >= 0 AND "maxRingAttempts" >= 1 AND "ringAttempt" <= "maxRingAttempts");

-- THE TYPE AND THE BREAK MUST AGREE.
--
-- A BREAK_RESUME with no break has nothing to remind anybody about, and a
-- WORKDAY_END attached to a break is describing something that cannot happen.
-- Both are malformed rather than merely unusual, so neither is storable.
ALTER TABLE "workday_reminders"
  ADD CONSTRAINT "workday_reminders_type_matches_break"
  CHECK (
    ("type" = 'BREAK_RESUME' AND "breakLogId" IS NOT NULL)
    OR
    ("type" = 'WORKDAY_END' AND "breakLogId" IS NULL)
  );
