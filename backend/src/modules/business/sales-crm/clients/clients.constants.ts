/** Client constants. WP-13 owns them; WP-12 imports them rather than keeping copies. */

export const CLIENT_ACTIVITY_TYPES = ['CALL', 'EMAIL', 'MEETING', 'NOTE'] as const;
export type ClientActivityType = (typeof CLIENT_ACTIVITY_TYPES)[number];

/** OWNER notes are seen by their author and Admin / Super Admin; the others by every client viewer (source rule). */
export const CLIENT_NOTE_VISIBILITIES = ['OWNER', 'ALL_AUTHORIZED_USERS'] as const;
export type ClientNoteVisibility = (typeof CLIENT_NOTE_VISIBILITIES)[number];
export const DEFAULT_CLIENT_NOTE_VISIBILITY: ClientNoteVisibility = 'OWNER';

/** Follow-up states (no Cancelled: deletion is the only removal, and there is no delete route). */
export const CLIENT_FOLLOWUP_STATUSES = ['Pending', 'Completed'] as const;

/** Client fields only `clients.manage`, the owner and Admin / Super Admin may see (D13-3). */
export const CLIENT_COMMERCIAL_FIELDS = ['paymentTerms', 'logisticsValue'] as const;

export const CLIENT_LIST_MAX_PAGE_SIZE = 100;
export const CLIENT_OPTIONS_MAX = 50;
