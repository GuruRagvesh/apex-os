// Sales CRM — Analytics response types (WP-17). The shapes of the standalone CRM's analytics API, except that every
// money figure is `number | null`: `null` means the viewer may not see that amount ("Hidden"), never zero.

export interface AnalyticsFilters {
  from: string;
  to: string;
  ownerId?: string;
  departmentId?: string;
  leadSource?: string;
  employeeId?: string;
  stages?: string[];
}

export interface FilterOptions {
  owners: Array<{ id: string; name: string }>;
  departments: Array<{ id: string; name: string }>;
  leadSources: string[];
  stages: string[];
  employees: Array<{ id: string; name: string }>;
}

export interface OverviewAnalytics {
  filters: AnalyticsFilters;
  kpis: {
    newClientsAdded: number;
    newClientsApproached: number;
    pipelineValue: number | null;
    requirementsAdded: number;
    leadInformationRatio: number;
    revenueAdded: number | null;
    conversionRate: number;
  };
  activeLeads: number;
  stageDistribution: Array<{ stage: string; leadCount: number; percentageOfTotal: number; requirementsCount: number; averageStageAgeDays: number }>;
  newBusinessVsRepeatBusiness: Array<{
    companyId: string;
    companyName: string;
    leadId: string;
    ownerId: string | null;
    ownerName: string;
    stage: 'Level 5' | 'Level 6' | 'Level 5 & Level 6';
    clientType: 'New Client' | 'Existing Client' | 'New & Existing Client';
    businessType: 'Pipeline & Repeat Revenue';
    businessValue: number | null;
    newBusinessPipeline: number | null;
    repeatRevenue: number | null;
    requirementsCount: number;
    activityCount: number;
    connectedCallCount: number;
    latestActivityType: string | null;
    latestActivityDescription: string | null;
    latestActivityBy: string | null;
    latestActivityAt: string | null;
    daysSinceLastActivity: number | null;
  }>;
  companyAnalysis: Array<{ companyId: string; companyName: string; leadCount: number; requirementsCount: number; informationCompleteness: number; pipelineValue: number | null; revenueAdded: number | null }>;
  requirementContributors: Array<{
    companyId: string;
    companyName: string;
    requirementCount: number;
    requirementStatusDistribution: Record<string, number>;
    requirementOwner: string | null;
    currentLeadOwners: string[];
    openPipeline: number | null;
    wonRevenue: number | null;
    lastRequirementAt: string | null;
  }>;
  companyWiseLeads: Array<{ companyId: string; companyName: string; leadCount: number; owners: string[]; currentStageDistribution: Record<string, number>; averageLeadScore: number; informationCompleteness: number }>;
}

export interface ManagerAnalytics {
  filters: AnalyticsFilters;
  kpis: { newLeadsAdded: number; newLeadsUnassigned?: number; callCount: number; connectedCalls: number; engagements: number; stageChanges: number; informationAdded: number };
  attentionCounts: { overdueTasks: number; missedTasks: number; pendingTasks: number; leadsWithNoTask: number; highScoreEngagements: number; informationAdded: number };
  followups: {
    onTime: number;
    completedLate: number;
    missed: number;
    overdue: number;
    pending: number;
    onTimeRate: number;
    timeline: Array<{ date: string; onTime: number; completedLate: number; missed: number; overdue: number; pending: number }>;
  };
  recentPattern: {
    granularity: 'day' | 'week' | 'month';
    timeline: Array<{
      date: string;
      newLeads: number;
      calls: number;
      connectedCalls: number;
      engagements: number;
      stageChanges: number;
      informationAdded: number;
      onTimeFollowups: number;
      completedLateFollowups: number;
      overdueFollowups: number;
      missedFollowups: number;
    }>;
  };
  leaders: Record<string, { personId: string; personName: string; metric: string; value: number } | null>;
  personPerformance: Array<{
    personId: string;
    personName: string;
    role: string | null;
    department: string | null;
    newLeads: number;
    calls: number;
    connectedCalls: number;
    otherCalls: number;
    connectionRate: number;
    stageChanges: number;
    informationAdded: number;
    engagementActivities: number;
    onTimeFollowups: number;
    completedLateFollowups: number;
    pendingFollowups: number;
    overdueFollowups: number;
    missedFollowups: number;
    conversionsPerformed: number;
    pipelineOwned: number | null;
    revenueGenerated: number | null;
    currentLeadPortfolio: number;
    totalActivity: number;
  }>;
}

export interface LifecycleAnalytics {
  filters: AnalyticsFilters;
  totalMovements: number;
  stages: string[];
  transitions: Array<{ employeeId: string; employeeName: string; departmentId: string; departmentName: string; previousStage: string; newStage: string; direction: 'forward' | 'backward'; movementCount: number }>;
}

export interface DrilldownResponse {
  kind: string;
  title: string;
  records: Array<Record<string, string | number | null>>;
}
