/**
 * Deal vocabularies (WP-14). They are the source CRM's (migration 20260714090000) and equal the WP-06 CHECK constraints on
 * `sales_deals`, so a value the DTO accepts is a value the database accepts, and a user gets a controlled 400 instead of a
 * raw constraint error.
 */
export const DEAL_STAGES = ['Proposal Sent', 'Negotiation', 'Confirmed', 'Payment Pending', 'Won', 'Lost', 'Closed', 'Cancelled'] as const;
export const DEAL_PAYMENT_STATUSES = ['Pending', 'Partial', 'Paid'] as const;
export const DEAL_STATUSES = ['Active', 'Closed'] as const;

/** `value_next` is numeric(15,2): at most 13 integer digits and two decimals. */
export const DEAL_VALUE_MAX = 9_999_999_999_999.99;

export const DEAL_LIST_MAX_PAGE_SIZE = 100;

export type DealStage = (typeof DEAL_STAGES)[number];
