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
    definition: 'Manually recorded activities (calls, emails, meetings, messages and other free-text types) by person, lead, type and date. System entries such as stage changes and edits are not activities.',
    dateBasis: 'Activity time (when the activity happened)', openQuestions: [] },
  { slug: 'leads-no-contact', title: 'Leads with No Contact', status: 'pending', person: 'Lead owner',
    definition: 'Leads that have not been contacted.', dateBasis: 'Snapshot or creation cohort (to be confirmed)',
    openQuestions: ['Does "no contact" mean missing contact details (no phone / email), or no contact attempt recorded?'] },
  { slug: 'leads-no-task', title: 'Leads with No Task', status: 'ready', person: 'Lead owner',
    definition: 'Leads whose only history is the automatic lead-created entry: no manually added activity, task or follow-up, ever. This is not an inactivity report.',
    dateBasis: 'Current snapshot (the Date filter does not apply)', openQuestions: [] },
  { slug: 'last-connect', title: 'Last Connect Report by Days', status: 'pending', person: 'Lead owner',
    definition: 'The last explicit recorded communication with each lead and the days since. A stage change alone is not a connection.',
    dateBasis: 'Connection time', openQuestions: ['Which activity types count as a connection (for example Call with a connected outcome, Email, Meeting, WhatsApp)?'] },
  { slug: 'stage-changes', title: 'Lead Stage Change Analysis', status: 'ready', person: 'The person who changed the stage',
    definition: 'Every genuine stage transition (unchanged saves excluded; repeated moves count separately), with who made it and when, and the lead\'s current stage.',
    dateBasis: 'Transition time', openQuestions: [] },
  { slug: 'leads-no-information', title: 'Leads with No Information', status: 'pending', person: 'Lead owner',
    definition: 'Leads missing the information the business needs.', dateBasis: 'Current snapshot',
    openQuestions: ['Which lead fields must be filled for a lead to count as having information?'] },
  { slug: 'new-leads', title: 'New Lead Addition Report', status: 'ready', person: 'The person who created the lead',
    definition: 'Leads created in the period, credited to their creator, with their current owner, stage and source.',
    dateBasis: 'Lead creation time', openQuestions: [] },
  { slug: 'first-contact', title: 'First Contact Report', status: 'pending', person: 'Lead owner',
    definition: 'Elapsed time from lead creation to the first qualifying contact, distinguishing the first attempt from the first successful connection.',
    dateBasis: 'Creation cohort, then contact time', openQuestions: ['Which is the headline: first attempt or first successful connection?', 'Which activity types count as a contact attempt and as a connection?'] },
  { slug: 'lead-stages', title: 'Lead Stage Analysis', status: 'ready', person: 'Lead owner',
    definition: 'How many leads are in each stage right now, in the CRM\'s stage order (including Cold, Hold, Invalid and Closed).',
    dateBasis: 'Current snapshot (the Date filter does not apply; this is not historical)', openQuestions: [] },
  { slug: 'pipeline', title: 'Lead Pipeline Report', status: 'partial', person: 'Lead owner',
    definition: 'The pipeline by the existing stage model: lead counts per stage group. Further measures (values, ageing, velocity) are pending.',
    dateBasis: 'Current snapshot (the Date filter does not apply)', openQuestions: ['Which pipeline measures beyond stage counts are wanted (deal value, age in stage, velocity)?'] },
  { slug: 'follow-ups', title: 'Lead Follow-up Report', status: 'ready', person: 'The person the follow-up belongs to (its creator, the CRM\'s follow-up assignee)',
    definition: 'Planned, pending, completed and overdue follow-ups, by a date basis you choose: scheduled date, completion date or overdue.',
    dateBasis: 'The selected basis: scheduled (due) date, completion date, or overdue (due date in the period and still incomplete)', openQuestions: [] },
  { slug: 'duplicates', title: 'Lead Duplicate Report', status: 'pending', person: 'Lead owner',
    definition: 'Candidate groups of possible duplicate leads. Nothing is ever merged or deleted from this report.', dateBasis: 'Current snapshot',
    openQuestions: ['Which fields make two leads candidates (email, phone, company + contact name, normalisation rules)?'] },
  { slug: 'sources', title: 'Lead Source Report', status: 'ready', person: 'Lead owner',
    definition: 'Leads created in the period grouped by their recorded source. A lead with several sources counts under each; leads with none are shown as "No source".',
    dateBasis: 'Lead creation time', openQuestions: [] },
] as const;

export const REPORT_SLUGS = ANALYTICS_REPORTS.map((report) => report.slug);

export function reportBySlug(slug: string): ReportDefinition | undefined {
  return ANALYTICS_REPORTS.find((report) => report.slug === slug);
}
