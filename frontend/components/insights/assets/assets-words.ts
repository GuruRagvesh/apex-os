// Dashboard 07 (Assets): the label, sentence and rule for each number.
// Copied from backend/src/modules/platform/insights/assets/assets.definitions.ts
// (the frontend never imports backend files). Status there: PROPOSED.
import type { OwnershipWord } from './assets-types';

export interface NumberWords {
  label: string;
  sentence: string;
  rule: string;
}

type Key = 'items' | 'withPeople' | 'spare' | 'inRepair' | 'requestsWaiting' | 'rentThisMonth';

export const ASSET_WORDS: Record<Key, NumberWords> = {
  items: { label: 'items we have', sentence: 'Laptops, phones, monitors and more', rule: 'Every registered item that has not been returned to its vendor or scrapped.' },
  withPeople: { label: 'are with people', sentence: 'Handed out now', rule: 'Items handed out to one person right now and marked as handed out. Items in repair are counted under repair.' },
  spare: { label: 'are spare', sentence: 'Ready to hand out', rule: 'Items marked available that nobody holds.' },
  inRepair: { label: 'are in repair', sentence: 'Marked in repair', rule: 'Items marked in repair. Days are counted from the repair date, or the day the repair was reported.' },
  requestsWaiting: { label: 'requests waiting', sentence: 'People asking for an item', rule: 'Asset requests still waiting for a decision. Approved and rejected requests are not counted.' },
  rentThisMonth: { label: 'rent this month', sentence: 'For rented items', rule: 'Rent recorded for the month, for every rented item, paid or not. A month with no rent records shows "—".' },
};

export const OWNERSHIP_WORDS: Record<OwnershipWord, string> = { OURS: 'Ours', RENTED: 'Rented', NOT_SET: 'Not set' };

export const WHOLE_COMPANY_ONLY = 'Whole company only';
