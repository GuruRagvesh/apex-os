// Dashboard 07 (Assets): the label and the one-line explanation ("i") for
// each number, and the title and explanation for each card.
// Number words are copied from
// backend/src/modules/platform/insights/assets/assets.definitions.ts
// (the frontend never imports backend files). Status there: PROPOSED.
import type { OwnershipWord } from './assets-types';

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

type Key = 'items' | 'withPeople' | 'spare' | 'inRepair' | 'requestsWaiting' | 'rentThisMonth';

export const ASSET_WORDS: Record<Key, NumberWords> = {
  items: { label: 'Total assets', info: 'Every registered item not returned to its vendor or scrapped.' },
  withPeople: { label: 'Assigned', info: 'Items handed out to one employee right now. Items in repair are not counted.' },
  spare: { label: 'Available', info: 'Items marked available that nobody holds.' },
  inRepair: { label: 'In repair', info: 'Items marked in repair, even if an employee still holds them.' },
  requestsWaiting: { label: 'Pending requests', info: 'Asset requests still waiting for a decision.' },
  rentThisMonth: { label: 'Rent this month', info: 'Rent recorded for the month for every rented item, paid or not.' },
};

export const ASSET_CARDS = {
  kinds: { title: 'Assets by type', info: 'Items of each type: assigned, available and in repair.' },
  requests: { title: 'Pending requests', info: 'Requests waiting for a decision, by type, with the oldest date.' },
  holders: { title: 'Assigned assets', info: 'Items held now, A to Z by employee or by the name as typed.' },
  repairs: { title: 'In repair', info: 'Items in repair, longest first.' },
  rent: { title: 'Rent by month', info: 'Rent recorded each month this financial year, in rupees.' },
  checks: { title: 'Needs review', info: 'Asset records that do not add up.' },
} satisfies Record<string, CardWords>;

export const OWNERSHIP_WORDS: Record<OwnershipWord, string> = { OURS: 'Ours', RENTED: 'Rented', NOT_SET: 'Not set' };

export const WHOLE_COMPANY_ONLY = 'Whole company only';

/** The "i" line for a number that is not counted per department. */
export const WHOLE_COMPANY_ONLY_INFO = 'Shown for the whole company only, not per department.';
