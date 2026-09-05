-- Comp Off: claims, approvals, and extensions.
--
-- STRICTLY ADDITIVE. Two new tables, one new enum, new nullable columns, and
-- one column backfilled from a value the row already carries. Nothing is
-- dropped, renamed, narrowed, or reinterpreted, and no existing value changes
-- meaning.

-- CreateEnum
CREATE TYPE "CompOffRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- ────────────────────────────────────────────────────────────────────────────
-- Leave policy: comp off validity in calendar months
--
-- BOTH COLUMNS ARE NULLABLE WITH NO DEFAULT. That is the whole point. A NOT
-- NULL DEFAULT would convert every leave policy in the table to month
-- arithmetic the instant this ran, silently moving the expiry rule for
-- policies nobody edited. A policy becomes month-based only when a human sets
-- both values; until then compOffExpiryDays keeps meaning exactly what it
-- means today.
ALTER TABLE "leave_policies"
  ADD COLUMN "compOffDefaultValidityMonths"      INTEGER,
  ADD COLUMN "compOffMaximumTotalValidityMonths" INTEGER;

ALTER TABLE "leave_policies"
  ADD CONSTRAINT "leave_policies_comp_off_validity_coherent"
  CHECK (
    -- Both or neither. Half a configuration is refused here rather than
    -- completed from the days column: a default measured in months beside a
    -- ceiling measured in days is a rule nobody wrote and nobody would notice.
    (("compOffDefaultValidityMonths" IS NULL) = ("compOffMaximumTotalValidityMonths" IS NULL))
    AND (
      "compOffDefaultValidityMonths" IS NULL
      OR (
        -- Zero months would expire a credit the moment it was granted.
        "compOffDefaultValidityMonths" > 0
        AND "compOffMaximumTotalValidityMonths" > 0
        -- A ceiling below the default would make every credit born already
        -- past its own maximum, and therefore never extendable.
        AND "compOffMaximumTotalValidityMonths" >= "compOffDefaultValidityMonths"
      )
    )
  );

-- The legacy column keeps its meaning, but zero or negative days was never
-- valid under it either.
ALTER TABLE "leave_policies"
  ADD CONSTRAINT "leave_policies_comp_off_expiry_days_positive"
  CHECK ("compOffExpiryDays" > 0);

-- ────────────────────────────────────────────────────────────────────────────
-- Comp off credits: the grant anchor, and the extension record
ALTER TABLE "comp_off_credits"
  ADD COLUMN "grantedOn"         DATE,
  ADD COLUMN "originalExpiresAt" DATE,
  ADD COLUMN "extendedById"      TEXT,
  ADD COLUMN "extendedAt"        TIMESTAMP(3),
  ADD COLUMN "extensionReason"   TEXT;

-- grantedOn is added nullable, backfilled, and only then made NOT NULL. Adding
-- it NOT NULL outright fails on any table that already has rows, and giving it
-- a constant default would date every historical credit to the day this
-- migration ran.
--
-- The backfill is a DERIVATION, not a rewrite: earnedAt is the row's creation
-- timestamp, so for every credit that already exists it IS the moment that
-- credit was granted. No existing value is altered.
--
-- THE TIMEZONE IS NAMED, NOT INHERITED. earnedAt is `timestamp without time
-- zone` holding UTC wall-clock, and the company day is Asia/Kolkata (+05:30) --
-- so a credit created at 20:00 UTC belongs to the NEXT company day. Casting
-- straight to ::date would silently use UTC and put such a credit a day early;
-- a single `AT TIME ZONE 'UTC'` is worse still, because it renders in whatever
-- the running session's TimeZone happens to be, which makes the result differ
-- between a developer's machine and the server. Both conversions are therefore
-- written out: interpret as UTC, then read in company time.
UPDATE "comp_off_credits"
  SET "grantedOn" = ("earnedAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Kolkata')::date
  WHERE "grantedOn" IS NULL;

ALTER TABLE "comp_off_credits" ALTER COLUMN "grantedOn" SET NOT NULL;

-- An extension with no author and no timestamp is not an approval, it is an
-- edit. Either the whole extension is recorded or none of it is.
ALTER TABLE "comp_off_credits" ADD CONSTRAINT "comp_off_credits_extension_complete"
  CHECK (
    ("extendedAt" IS NULL AND "extendedById" IS NULL AND "originalExpiresAt" IS NULL)
    OR
    ("extendedAt" IS NOT NULL AND "extendedById" IS NOT NULL AND "originalExpiresAt" IS NOT NULL)
  );

-- An extension moves an expiry FORWARD. Never backwards.
ALTER TABLE "comp_off_credits" ADD CONSTRAINT "comp_off_credits_extension_moves_forward"
  CHECK ("originalExpiresAt" IS NULL OR "expiresAt" >= "originalExpiresAt");

-- ────────────────────────────────────────────────────────────────────────────
-- CreateTable
CREATE TABLE "comp_off_requests" (
    "id" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "workedDate" DATE NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "CompOffRequestStatus" NOT NULL DEFAULT 'PENDING',
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT,
    "grantedCreditId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "comp_off_requests_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "comp_off_extension_requests" (
    "id" TEXT NOT NULL,
    "creditId" TEXT NOT NULL,
    "requestedById" TEXT NOT NULL,
    "requestedExpiry" DATE NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "CompOffRequestStatus" NOT NULL DEFAULT 'PENDING',
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT,
    "previousExpiry" DATE,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "comp_off_extension_requests_pkey" PRIMARY KEY ("id")
);

-- ── Decision completeness ───────────────────────────────────────────────────
--
-- A decided request names who decided it and when. A PENDING one names nobody
-- and, critically, carries no credit: entitlement must not exist before the
-- approval that created it.
ALTER TABLE "comp_off_requests" ADD CONSTRAINT "comp_off_requests_decision_complete"
  CHECK (
    (status = 'PENDING'  AND "decidedById" IS NULL AND "decidedAt" IS NULL
                         AND "grantedCreditId" IS NULL)
    OR
    (status = 'REJECTED' AND "decidedById" IS NOT NULL AND "decidedAt" IS NOT NULL
                         AND "grantedCreditId" IS NULL)
    OR
    -- AN APPROVED REQUEST MUST POINT AT ITS CREDIT. Approving without granting
    -- is the failure this table exists to make impossible: the employee is
    -- told yes and holds nothing.
    (status = 'APPROVED' AND "decidedById" IS NOT NULL AND "decidedAt" IS NOT NULL
                         AND "grantedCreditId" IS NOT NULL)
  );

ALTER TABLE "comp_off_requests" ADD CONSTRAINT "comp_off_requests_reason_present"
  CHECK (length(btrim(reason)) >= 5);

ALTER TABLE "comp_off_extension_requests"
  ADD CONSTRAINT "comp_off_extension_requests_decision_complete"
  CHECK (
    (status = 'PENDING' AND "decidedById" IS NULL AND "decidedAt" IS NULL
                        AND "previousExpiry" IS NULL)
    OR
    (status <> 'PENDING' AND "decidedById" IS NOT NULL AND "decidedAt" IS NOT NULL
                         AND "previousExpiry" IS NOT NULL)
  );

ALTER TABLE "comp_off_extension_requests"
  ADD CONSTRAINT "comp_off_extension_requests_reason_present"
  CHECK (length(btrim(reason)) >= 5);

-- ── Indexes ─────────────────────────────────────────────────────────────────
CREATE UNIQUE INDEX "comp_off_requests_grantedCreditId_key" ON "comp_off_requests"("grantedCreditId");
CREATE INDEX "comp_off_requests_employeeId_status_idx" ON "comp_off_requests"("employeeId", "status");
CREATE INDEX "comp_off_requests_status_requestedAt_idx" ON "comp_off_requests"("status", "requestedAt");
CREATE INDEX "comp_off_requests_workedDate_idx" ON "comp_off_requests"("workedDate");
CREATE INDEX "comp_off_extension_requests_creditId_status_idx" ON "comp_off_extension_requests"("creditId", "status");
CREATE INDEX "comp_off_extension_requests_status_requestedAt_idx" ON "comp_off_extension_requests"("status", "requestedAt");

-- ── One OPEN claim at a time ────────────────────────────────────────────────
--
-- PARTIAL, and Prisma cannot express it, which is why these two are written by
-- hand. A plain unique on (employeeId, workedDate) would permanently bar an
-- employee from re-claiming a day whose first claim was rejected over a typo.
-- Restricting it to PENDING forbids the thing that is actually wrong -- two
-- open claims for the same day, which two managers could approve at once --
-- while leaving a refused claim re-submittable.
--
-- The guarantee that a day yields AT MOST ONE CREDIT is not this index. It is
-- comp_off_credits' own unique constraint on (employeeId, earnedFromBusinessDate),
-- which already exists and holds however many claims were made.
CREATE UNIQUE INDEX "comp_off_requests_one_open_claim_per_day"
  ON "comp_off_requests"("employeeId", "workedDate") WHERE status = 'PENDING';

CREATE UNIQUE INDEX "comp_off_extension_requests_one_open_per_credit"
  ON "comp_off_extension_requests"("creditId") WHERE status = 'PENDING';

-- ── Foreign keys ────────────────────────────────────────────────────────────
ALTER TABLE "comp_off_credits" ADD CONSTRAINT "comp_off_credits_extendedById_fkey" FOREIGN KEY ("extendedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "comp_off_requests" ADD CONSTRAINT "comp_off_requests_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "comp_off_requests" ADD CONSTRAINT "comp_off_requests_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "comp_off_requests" ADD CONSTRAINT "comp_off_requests_grantedCreditId_fkey" FOREIGN KEY ("grantedCreditId") REFERENCES "comp_off_credits"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "comp_off_extension_requests" ADD CONSTRAINT "comp_off_extension_requests_creditId_fkey" FOREIGN KEY ("creditId") REFERENCES "comp_off_credits"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "comp_off_extension_requests" ADD CONSTRAINT "comp_off_extension_requests_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "comp_off_extension_requests" ADD CONSTRAINT "comp_off_extension_requests_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
