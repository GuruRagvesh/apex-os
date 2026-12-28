// The People tab response (GET /api/hr-analytics/people). The frontend keeps
// a copy of these types in components/hr-management/people/people-types.ts.

export type EmploymentBucket = 'FULL_TIME' | 'PROBATION' | 'INTERN' | 'SERVING_NOTICE' | 'OTHER';
export type GenderBucket = 'women' | 'men' | 'nonBinary' | 'preferNotToSay' | 'notRecorded';

/** A count that may be hidden because the group is smaller than SMALL_GROUP_MIN. */
export interface MaybeHidden {
  count: number | null;
  share: number | null;
  hidden: boolean;
}

export interface PeopleRange {
  fromMonth: string;
  toMonth: string;
  from: string;
  to: string;
  /** Last day counted: the range end, or today when the range is still running. */
  until: string;
  today: string;
  /** First month of the financial year (from the setting; 4 = April). */
  fyStartMonth: number;
  /** First month anyone in view was employed (at most ten years back), for "All time"; null when no one has dates. */
  earliestMonth: string | null;
}

export interface PeopleKpis {
  headcount: number;
  employmentMix: Record<EmploymentBucket, number>;
  genderMix: Record<GenderBucket, MaybeHidden>;
  /** One department, type or team with a gender group under 5: no gender split at all. */
  genderTooFew: boolean;
  attrition: {
    /**
     * Leavers in the 12 months up to the end of the selected dates ÷ average
     * headcount over those months; null when that average is under SMALL_GROUP_MIN.
     */
    rate: number | null;
    leavers: number;
    averageHeadcount: number;
    /** The 12-month window, YYYY-MM. */
    fromMonth: string;
    toMonth: string;
    /** Same as rate; kept for older clients. */
    last12Months: number | null;
    /** True when last12Months is above ATTRITION_FLAG_LEVEL. */
    flagged: boolean;
  };
  tenure: { averageYears: number | null; medianYears: number | null; longestYears: number | null };
  age: {
    /** Null when fewer than SMALL_GROUP_MIN people have a date of birth. */
    averageYears: number | null;
    /** People in headcount with a date of birth. */
    known: number;
    notRecorded: number;
    largestGroup: { key: string; label: string; count: number } | null;
  };
  newJoiners: { count: number; share: number | null };
  netChange: { joined: number; left: number; net: number };
}

export type UpcomingKind = 'lastWorkingDay' | 'joining' | 'birthday' | 'anniversary' | 'probationEnd' | 'contractEnd';

export interface UpcomingEvent {
  kind: UpcomingKind;
  /** The day of the event this time round (for a birthday: this year's date, never the birth year). */
  date: string;
  /** What the page shows in the Date column, e.g. "28 Nov". */
  dayLabel: string;
  personId: string;
  name: string;
  department: string;
  detail: string;
}

export interface DepartmentRef {
  id: string;
  label: string;
}

export interface PeopleListRow {
  id: string;
  name: string;
  department: string;
  type: string;
  joined: string | null;
  lastDay: string | null;
  status: 'Joined' | 'Rejoined' | 'Left' | 'Serving notice' | 'Active' | 'Joining soon';
  tenure: string;
}

export interface PeopleTabData {
  scope: 'COMPANY' | 'TEAM';
  range: PeopleRange;
  canExportCsv: boolean;
  assumptions: {
    attritionFlagLevel: { value: number; toConfirm: true };
    newJoinerMonths: number;
    smallGroupMin: number;
  };
  dataGaps: Array<{ key: string; text: string; count?: number }>;
  kpis: PeopleKpis;
  upcoming: {
    from: string;
    to: string;
    counts: Record<UpcomingKind, number>;
    events: UpcomingEvent[];
    notAvailable: Array<{ key: 'probationEnds' | 'contractEnds'; label: string; reason: string }>;
    /** People here today who need an end date HR has not entered yet (shown as "Not recorded"). */
    notRecorded: { probationEnds: number; contractEnds: number };
  };
  makeup: {
    /**
     * Gender, tenure and age are personal facts: rows follow the under-5 rule (hr-small-groups.ts).
     * `hidden` rows carry no figures; `includes` is only on the merged row and names what is in it.
     */
    byDepartment: Array<DepartmentRef & { total: number; split: Record<EmploymentBucket, number> }>;
    ageGroups: { averageYears: number | null; notRecorded: number; groups: Array<{ key: string; label: string; count: number }> | null };
    genderByDepartment: Array<DepartmentRef & { total: number; hidden: boolean; split: Record<GenderBucket, number> | null; includes?: string[] }>;
    tenureAgeByDepartment: {
      rows: Array<DepartmentRef & { people: number; hidden: boolean; averageTenureYears: number | null; averageAgeYears: number | null; includes?: string[] }>;
      company: { averageTenureYears: number | null; averageAgeYears: number | null };
    };
  };
  movement: {
    granularity: 'month' | 'quarter';
    buckets: Array<{ key: string; label: string; joined: number | null; left: number | null }>;
    byDepartment: Array<DepartmentRef & { joined: number; left: number }>;
    heatmap: {
      years: Array<{ label: string; months: Array<{ month: string; left: number | null }>; left: number; attrition: number | null }>;
    };
  };
  list: {
    moving: { total: number; rows: PeopleListRow[] };
    everyone: { total: number; rows: PeopleListRow[] };
  };
  filters: { departments: DepartmentRef[]; types: Array<{ key: EmploymentBucket; label: string }> };
  generatedAt: string;
}
