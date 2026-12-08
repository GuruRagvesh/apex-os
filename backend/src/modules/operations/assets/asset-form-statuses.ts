/**
 * Asset form statuses (Block 7 item 4 follow-up). Kept as a String column with
 * a CHECK constraint in SQL (asset_forms_status_check); this is the list in code.
 *
 *   SENT                  HR sent it; the employee fills it in online.
 *   PRINTED               HR printed it for a paper signature (POST /asset-forms/:id/printed).
 *   SIGNED_COPY_RECEIVED  A signed copy was uploaded from SENT or PRINTED; HR checks it
 *                         and completes the form (POST /asset-forms/:id/verify).
 *   SUBMITTED             Filled in online; some assets wait for HR (review / check-in).
 *   COMPLETED             Done.
 *   CANCELLED             HR withdrew it.
 */
export const ASSET_FORM_STATUSES = ['SENT', 'PRINTED', 'SIGNED_COPY_RECEIVED', 'SUBMITTED', 'COMPLETED', 'CANCELLED'] as const;
export type AssetFormStatus = (typeof ASSET_FORM_STATUSES)[number];

/**
 * Not filled in online yet: the employee may still submit it online, HR may cancel it.
 * A paper copy alone does not record the assets in Apex, so online submit stays open
 * after a signed copy arrives too.
 */
export const OPEN_FORM_STATUSES: readonly string[] = ['SENT', 'PRINTED', 'SIGNED_COPY_RECEIVED'];
/** HR can send the "fill in your form" email again (not once a signed copy is in). */
export const RESENDABLE_FORM_STATUSES: readonly string[] = ['SENT', 'PRINTED'];
/** Uploading a signed copy moves these to SIGNED_COPY_RECEIVED; other statuses keep theirs. */
export const AWAITING_SIGNATURE_STATUSES: readonly string[] = ['SENT', 'PRINTED'];
/** Still needs someone to act (HR analytics "open forms"). */
export const ACTIVE_FORM_STATUSES: readonly string[] = ['SENT', 'PRINTED', 'SIGNED_COPY_RECEIVED', 'SUBMITTED'];

export const isOpenForm = (status: string) => OPEN_FORM_STATUSES.includes(status);
