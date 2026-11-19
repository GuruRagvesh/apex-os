// Dashboard 08 (Sales): the label, sentence and rule for each number.
// Copied from backend/src/modules/platform/insights/sales/sales.definitions.ts
// (the frontend never imports backend files). Status there: PROPOSED.

export interface NumberWords {
  label: string;
  sentence: string;
  rule: string;
}

type Key = 'newLeadsThisMonth' | 'followupsDueToday' | 'followupsMissed' | 'dealsOpen' | 'dealsWonThisMonth' | 'wonValueThisMonth';

export const SALES_WORDS: Record<Key, NumberWords> = {
  newLeadsThisMonth: { label: 'new leads this month', sentence: 'Companies added', rule: 'Leads saved in Apex this month, whatever their step now.' },
  followupsDueToday: { label: 'follow-ups due today', sentence: 'Calls and emails to make', rule: 'Follow-ups set for today on leads saved in Apex. A follow-up cannot be marked done yet, so ones already made today still count.' },
  followupsMissed: { label: 'follow-ups missed', sentence: 'Past their date, not done', rule: 'Not available yet: a follow-up cannot be marked done in Apex, so a past date does not show it was missed.' },
  dealsOpen: { label: 'deals open', sentence: 'Not yet won or lost', rule: 'Not available yet: deals are not saved from any Sales screen and cannot be moved on.' },
  dealsWonThisMonth: { label: 'deals won this month', sentence: 'Closed and won', rule: 'Not available yet: no deal stores when it was won.' },
  wonValueThisMonth: { label: 'won this month', sentence: 'Value of deals won', rule: 'Not available yet: no deal stores when it was won.' },
};

export const NOT_AVAILABLE_YET = 'Not available yet';

export const ONLY_SAVED_LEADS = 'Only leads saved in Apex count. Leads kept only on the Sales screens are not seen here.';
