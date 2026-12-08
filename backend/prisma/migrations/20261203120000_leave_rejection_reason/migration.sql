-- Keep the approver's optional rejection reason so the employee can see it.
ALTER TABLE "leave_requests" ADD COLUMN "rejectionReason" TEXT;
