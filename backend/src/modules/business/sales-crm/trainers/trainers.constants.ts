/** Trainer constants. WP-13 owns them; WP-12 imports them rather than keeping copies. */

/** The values of the `SalesCrmTrainerAvailability` enum. */
export const TRAINER_AVAILABILITIES = ['AVAILABLE', 'ASSIGNED_BUSY', 'ON_LEAVE'] as const;
export type TrainerAvailabilityValue = (typeof TRAINER_AVAILABILITIES)[number];

export const TRAINER_DOCUMENT_TYPES = ['RESUME', 'CONTRACT', 'CERTIFICATE', 'IDENTITY', 'OTHER'] as const;
export type TrainerDocumentType = (typeof TRAINER_DOCUMENT_TYPES)[number];

/** Document categories (and their links) only `trainers.manage`, the owner and Admin / Super Admin may see (D13-6). */
export const RESTRICTED_TRAINER_DOCUMENT_TYPES: readonly TrainerDocumentType[] = ['IDENTITY', 'CONTRACT'];

/** Trainer fields only `sourcing.trainer_budget.view`, the owner and Admin / Super Admin may see (D13-3). */
export const TRAINER_COMMERCIAL_FIELDS = ['dailyRate'] as const;

export const TRAINER_LIST_MAX_PAGE_SIZE = 100;
export const TRAINER_OPTIONS_MAX = 50;
