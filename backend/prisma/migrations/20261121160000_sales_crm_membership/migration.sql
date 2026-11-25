-- Sales CRM membership allowlist. Schema plus a deliberately minimal bootstrap: existing active SUPER_ADMIN accounts become
-- members so CRM administration cannot be locked out by this deploy. Nobody else is added here; every other person is added
-- through the audited membership API (or the reviewed reconciliation procedure). Idempotent.

CREATE TYPE "SalesCrmMembershipState" AS ENUM ('ACTIVE', 'REMOVED');

CREATE TABLE "sales_crm_members" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "state" "SalesCrmMembershipState" NOT NULL DEFAULT 'ACTIVE',
  "displayName" TEXT,
  "departmentId" TEXT,
  "roleLabel" TEXT,
  "reason" TEXT,
  "createdById" TEXT,
  "updatedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "sales_crm_members_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "sales_crm_members_userId_key" ON "sales_crm_members"("userId");
CREATE INDEX "sales_crm_members_state_idx" ON "sales_crm_members"("state");
CREATE INDEX "sales_crm_members_departmentId_idx" ON "sales_crm_members"("departmentId");

ALTER TABLE "sales_crm_members" ADD CONSTRAINT "sales_crm_members_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "sales_crm_members" ADD CONSTRAINT "sales_crm_members_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "departments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

INSERT INTO "sales_crm_members" ("id", "userId", "state", "reason", "updatedAt")
SELECT 'crmm_' || u."id", u."id", 'ACTIVE', 'Bootstrap: existing active SUPER_ADMIN', CURRENT_TIMESTAMP
FROM "users" u
JOIN "roles" r ON r."id" = u."roleId"
WHERE r."name" = 'SUPER_ADMIN' AND u."isActive" = true AND u."isSystemAccount" = false
ON CONFLICT ("userId") DO NOTHING;
