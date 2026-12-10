-- A person's own paid-leave balance per financial year (in place of the
-- policy's 14), and the leave balance sheet imports that write it.
CREATE TYPE "LeaveBalanceKind" AS ENUM ('ALLOWED', 'LEFT_ON_DATE');
CREATE TYPE "LeaveBalanceSource" AS ENUM ('SHEET', 'MANUAL');

CREATE TABLE "leave_balance_imports" (
    "id" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "fileSha256" TEXT NOT NULL,
    "financialYear" INTEGER NOT NULL,
    "importedById" TEXT NOT NULL,
    "importedByName" TEXT NOT NULL,
    "summary" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "leave_balance_imports_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "leave_balance_imports_fileSha256_financialYear_idx" ON "leave_balance_imports"("fileSha256", "financialYear");

CREATE TABLE "employee_leave_balances" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "financialYear" INTEGER NOT NULL,
    "kind" "LeaveBalanceKind" NOT NULL,
    "days" DECIMAL(6,2) NOT NULL,
    "asOfDate" DATE,
    "source" "LeaveBalanceSource" NOT NULL,
    "note" TEXT,
    "importId" TEXT,
    "actorId" TEXT NOT NULL,
    "actorName" TEXT NOT NULL,
    "history" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "employee_leave_balances_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "employee_leave_balances_userId_financialYear_key" ON "employee_leave_balances"("userId", "financialYear");
CREATE INDEX "employee_leave_balances_financialYear_idx" ON "employee_leave_balances"("financialYear");
ALTER TABLE "employee_leave_balances" ADD CONSTRAINT "employee_leave_balances_importId_fkey" FOREIGN KEY ("importId") REFERENCES "leave_balance_imports"("id") ON DELETE SET NULL ON UPDATE CASCADE;
