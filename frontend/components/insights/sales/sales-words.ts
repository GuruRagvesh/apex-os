// Dashboard 08 (Sales): the label and the one-line explanation ("i") for
// each number, and the title and explanation for each card.
// Number words are copied from
// backend/src/modules/platform/insights/sales/sales.definitions.ts
// (the frontend never imports backend files). Status there: PROPOSED.

export interface NumberWords {
  /** One to three words under the number. */
  label: string;
  /** One line, under 90 characters, shown by the "i". */
  info: string;
}

export interface CardWords {
  /** A short label, not a question. */
  title: string;
  /** One line, under 90 characters, shown by the "i". */
  info: string;
}

type Key = 'newLeadsThisMonth' | 'followupsDueToday' | 'followupsMissed' | 'dealsOpen' | 'dealsWonThisMonth' | 'wonValueThisMonth';

export const SALES_WORDS: Record<Key, NumberWords> = {
  newLeadsThisMonth: { label: 'New leads', info: 'Leads saved in Apex this month, whatever their step now.' },
  followupsDueToday: { label: 'Follow-ups due', info: 'Follow-ups set for today. Ones already made today still count.' },
  followupsMissed: { label: 'Follow-ups missed', info: 'Not available yet: a follow-up cannot be marked done in Apex.' },
  dealsOpen: { label: 'Open deals', info: 'Not available yet: deals are not saved from any Sales screen.' },
  dealsWonThisMonth: { label: 'Deals won', info: 'Not available yet: no deal stores when it was won.' },
  wonValueThisMonth: { label: 'Value won', info: 'Not available yet: no deal stores when it was won.' },
};

export const SALES_CARDS = {
  pipeline: { title: 'Pipeline', info: 'Leads at each step right now.' },
  followups: { title: 'Follow-ups', info: 'Follow-ups set for today, by time.' },
  sources: { title: 'Leads by source', info: 'New leads this month, by source as typed.' },
  weeks: { title: 'New leads by week', info: 'New leads per week, Monday to Sunday, last 8 weeks.' },
  deals: { title: 'Open deals', info: 'Deals not yet won or lost, biggest first.' },
  owners: { title: 'Leads by owner', info: 'Leads each employee looks after, A to Z, whatever the step.' },
} satisfies Record<string, CardWords>;

export const NOT_AVAILABLE_YET = 'Not available yet';

/** Shown under the tiles, so "Not available yet" stays on screen now that tiles have no sentence. */
export const NOT_AVAILABLE_TILES = 'Follow-ups missed, open deals, deals won and value won: not available yet.';

export const ONLY_SAVED_LEADS = 'Only leads saved in Apex count. Leads kept only on the Sales screens are not seen here.';
