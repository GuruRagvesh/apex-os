/**
 * The Analytics and Reports catalogue (2026-12-07): the 13 report pages, their definition, date basis and status. `ready` reports
 * are calculated on the server; `pending` ones answer "definition pending owner confirmation" and never return figures, so nothing is
 * fabricated. To finish a pending report: confirm its open questions, implement it in `TeamDashboardService.report`, flip it to ready.
 *
 * The frontend keeps a copy of the titles for its catalogue page (platforms/business/sales-crm/dashboard/frontend/lib/report-catalogue.ts);
 * a unit test keeps the two lists identical.
 */
export type ReportStatus = 'ready' | 'partial' | 'pending';

export interface ReportDefinition {
  slug: string;
  title: string;
  definition: string;
  /** What the Date filter means on this report. */
  dateBasis: string;
  /** What the Person filter means on this report. */
  person: string;
  status: ReportStatus;
  /** Open questions the owner must answer before the report (or its pending part) can be built. */
  openQuestions: string[];
}

export const ANALYTICS_REPORTS: readonly ReportDefinition[] = [
  { slug: 'activity', title: 'Activity Report', status: 'ready', person: 'The person who recorded the activity',
    definition: 'Work on leads by person: stage changes, activities recorded (Add Activity and Log Call), follow-ups added, follow-ups marked done and requirements added. Filter by Activity Type to count only some of these.',
    dateBasis: 'Activity time (when the activity happened)', openQuestions: [] },
  { slug: 'follow-up-analysis', title: 'Lead Follow-up Analysis by User', status: 'ready', person: 'The person who created the lead (email figures: the sender)',
    definition: 'Per lead creator: leads created, leads with activity, activities and leads not contacted. Email figures need confirmed sends.',
    dateBasis: 'Lead creation time for the lead cohort; activity and completion time for the work', openQuestions: [] },
  { slug: 'leads-no-contact', title: 'Leads with No Contact', status: 'ready', person: 'Lead owner',
    definition: 'Leads with no follow-up marked Done, ever (Call Back, Follow-up, Retry and the other follow-up types).', dateBasis: 'Lead creation time',
    openQuestions: [] },
  { slug: 'leads-no-task', title: 'Leads with No Task', status: 'ready', person: 'Lead owner',
    definition: 'Leads still at Created that nobody has worked on: no stage change, activity, follow-up or requirement since the lead was created. Leads moved to any other stage (Level 0 to Closed, Invalid or Hold) are not listed.',
    dateBasis: 'Current snapshot (the Date filter does not apply)', openQuestions: [] },
  { slug: 'stage-changes', title: 'Lead Stage Change Report', status: 'ready', person: 'The lead owner at the time of the change',
    definition: 'Genuine stage transitions (unchanged saves excluded; repeated moves count separately) by lead owner at the time or by the stage entered.',
    dateBasis: 'Lead creation time', openQuestions: [] },
  { slug: 'leads-no-information', title: 'Leads with Incomplete Information', status: 'ready', person: 'Lead owner',
    definition: 'Leads missing at least three of: phone number, email, location, lead source, designation, company size.', dateBasis: 'Lead creation time',
    openQuestions: [] },
  { slug: 'new-leads', title: 'New Lead Addition Report', status: 'ready', person: 'The person who created the lead',
    definition: 'Leads created in the period, credited to their creator, with their current owner, stage and source.',
    dateBasis: 'Lead creation time', openQuestions: [] },
  { slug: 'first-contact', title: 'Contact Report', status: 'ready', person: 'Lead owner',
    definition: 'First Contact: leads moved out of Created at least once, by the date of that first move. Last Contact: every lead, by the date of its latest activity of any kind. Leads at Hold, Closed or Invalid show only when those stages are ticked.',
    dateBasis: 'First Contact: the first move out of Created; Last Contact: the latest activity. Created At filters the creation date.', openQuestions: [] },
  { slug: 'pipeline', title: 'Lead Pipeline Report', status: 'partial', person: 'Lead owner',
    definition: 'The pipeline by the existing stage model: lead counts per stage group. Further measures (values, ageing, velocity) are pending.',
    dateBasis: 'Current snapshot (the Date filter does not apply)', openQuestions: ['Which pipeline measures beyond stage counts are wanted (deal value, age in stage, velocity)?'] },
  { slug: 'follow-ups', title: 'Lead Follow-up Report', status: 'ready', person: 'The person the follow-up belongs to (its creator, the CRM\'s follow-up assignee)',
    definition: 'Planned, pending, completed and overdue follow-ups, by a date basis you choose: scheduled date, completion date or overdue.',
    dateBasis: 'The selected basis: scheduled (due) date, completion date, or overdue (due date in the period and still incomplete)', openQuestions: [] },
  { slug: 'duplicates', title: 'Duplicate Leads Report', status: 'ready', person: 'Lead owner',
    definition: 'Groups of leads sharing a company, POC name, email or phone number. Nothing is merged or deleted automatically.', dateBasis: 'Current snapshot',
    openQuestions: [] },
  { slug: 'sources', title: 'Lead Source Report', status: 'ready', person: 'Lead owner',
    definition: 'Leads by recorded source. A lead with several sources counts under each; leads with none are shown as "No source".',
    dateBasis: 'Lead creation time', openQuestions: [] },
] as const;

export const REPORT_SLUGS = ANALYTICS_REPORTS.map((report) => report.slug);

export function reportBySlug(slug: string): ReportDefinition | undefined {
  return ANALYTICS_REPORTS.find((report) => report.slug === slug);
}
