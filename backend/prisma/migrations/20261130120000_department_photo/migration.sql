-- Departments redesign: a profile photo per department (colour is no longer shown).
ALTER TABLE "departments" ADD COLUMN "photoUrl" TEXT;

-- One pending team-lead request and one pending department-move request per person.
CREATE UNIQUE INDEX "employee_profile_change_requests_one_hierarchy_pending"
  ON "employee_profile_change_requests"("targetUserId", "requestType")
  WHERE "status" = 'PENDING_APPROVAL' AND "requestType" IN ('TEAM_LEAD_ASSIGNMENT', 'DEPARTMENT_MOVE');
