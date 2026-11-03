-- Phase 0C/0D (additive only): invitation-first onboarding, Sales CRM access
-- request lifecycle columns, and the access-change notification state table.
-- No UPDATE, DELETE or DROP. Existing users keep passwordSetupRequired = false.
-- No department flag is enabled and no user is granted CRM access here.

-- CreateEnum
CREATE TYPE "UserInvitationStatus" AS ENUM ('ACTIVE', 'ACCEPTED', 'REVOKED', 'EXPIRED');

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "passwordSetupRequired" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "sales_crm_access_requests" ADD COLUMN     "appliedSnapshot" JSONB,
ADD COLUMN     "baseProfileVersion" INTEGER,
ADD COLUMN     "cancelledAt" TIMESTAMP(3),
ADD COLUMN     "cancelledById" TEXT,
ADD COLUMN     "requestedRemoval" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "user_invitations" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "status" "UserInvitationStatus" NOT NULL DEFAULT 'ACTIVE',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sentAt" TIMESTAMP(3),
    "deliveryStatus" TEXT,
    "acceptedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "revokedReason" TEXT,

    CONSTRAINT "user_invitations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales_crm_access_states" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "hasAccess" BOOLEAN NOT NULL,
    "status" TEXT NOT NULL,
    "accessSource" TEXT NOT NULL,
    "functionsKey" TEXT NOT NULL,
    "scopeKey" TEXT NOT NULL,
    "expiryWarnedFor" TIMESTAMP(3),
    "scheduleNoticedFor" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sales_crm_access_states_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "user_invitations_tokenHash_key" ON "user_invitations"("tokenHash");

-- CreateIndex
CREATE INDEX "user_invitations_userId_status_idx" ON "user_invitations"("userId", "status");

-- CreateIndex
CREATE INDEX "user_invitations_status_expiresAt_idx" ON "user_invitations"("status", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "sales_crm_access_states_userId_key" ON "sales_crm_access_states"("userId");

-- AddForeignKey
ALTER TABLE "user_invitations" ADD CONSTRAINT "user_invitations_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales_crm_access_states" ADD CONSTRAINT "sales_crm_access_states_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

