import { Prisma } from '@prisma/client';
import { LeadCompletenessInput } from './analytics-metrics';

/** A person the actor may see in Analytics (their effective scope). */
export interface AnalyticsPerson {
  id: string;
  name: string;
  departmentId: string | null;
  departmentName: string | null;
  role: string | null;
}

export interface ADeal {
  id: string;
  leadId: string;
  leadOwnerId: string | null;
  stage: string;
  status: string;
  amount: Prisma.Decimal;
  wonAt: Date | null;
}

export interface AActivity {
  id: string;
  activityType: string;
  comment: string | null;
  message: string | null;
  previousStage: string | null;
  newStage: string | null;
  stageDetails: unknown;
  occurredAt: Date;
  createdById: string | null;
  createdByName: string | null;
}

export interface AFollowup {
  id: string;
  status: string;
  dueAt: Date;
  completedAt: Date | null;
  createdById: string | null;
}

export interface ARequirement {
  id: string;
  status: string;
  createdAt: Date;
  createdById: string | null;
  createdByName: string | null;
  ownerName: string | null;
}

/** A scoped, non-archived lead with everything the three views read. Stage and source use the standalone CRM's names. */
export interface ALead {
  id: string;
  ownerId: string | null;
  ownerName: string;
  ownerDepartmentId: string | null;
  createdById: string | null;
  company: string;
  companyId: string | null;
  poc: string;
  stage: string;
  source: string;
  leadScore: number | null;
  createdAt: Date;
  info: LeadCompletenessInput;
  activities: AActivity[];
  followups: AFollowup[];
  requirements: ARequirement[];
  deals: ADeal[];
}
