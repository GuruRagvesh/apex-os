/**
 * Signatures and signed copies on asset forms (Block 7 item 4; schema proposal
 * 2.1 and 2.2). Pure rules, shared by the forms service (submit) and the form
 * files service (saved signatures, signed copies).
 *
 * Retention (owner decision, 7 Dec 2026): signatures and signed copies are kept
 * as long as the asset record. Nothing here deletes one; cancelling a form keeps
 * them, and the user lifecycle reassigns their owner instead of deleting them.
 */

/**
 * How the employee signed. PHOTO: a live camera photo of them, taken while filling in the form.
 * DRAWN, TYPED and TICK_BOX are on older forms only (replaced by the photo, owner 28 Dec 2026).
 */
export const SIGNATURE_METHODS = ['PHOTO', 'DRAWN', 'TYPED', 'UPLOADED_COPY', 'TICK_BOX'] as const;
export type SignatureMethod = (typeof SIGNATURE_METHODS)[number];
/** What the employee may choose on the online form; UPLOADED_COPY comes from uploading a signed copy. */
export const ONLINE_SIGNATURE_METHODS = ['PHOTO'] as const;

/** The employee's camera photo: JPEG, 5 MB at most (the same limit as request photos). */
export const EMPLOYEE_PHOTO_MAX_BYTES = 5 * 1024 * 1024;
export const EMPLOYEE_PHOTO_TYPES = ['image/jpeg'] as const;

/** HR's saved signature: PNG when drawn, or an uploaded JPEG, 200 KB at most. */
export const SIGNATURE_MAX_BYTES = 200 * 1024;
export const SIGNATURE_TYPES = ['image/png', 'image/jpeg'] as const;

/** A signed copy of the form: PDF or image, 10 MB at most, 10 per form. */
export const SIGNED_COPY_MAX_BYTES = 10 * 1024 * 1024;
export const SIGNED_COPY_MAX_COUNT = 10;
export const SIGNED_COPY_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'] as const;

export interface FormForFiles {
  recipientId: string;
  status: string;
}

/**
 * Who may see a form's signatures and signed copies: the employee it was sent
 * to, and HR/admin (`isManager`, worked out on the server). The same people may
 * add a signed copy while the form is not cancelled.
 */
export function formFileRights(actor: { id: string; isManager: boolean }, form: FormForFiles) {
  const canView = form.recipientId === actor.id || actor.isManager;
  return { canView, canUpload: canView && form.status !== 'CANCELLED' };
}
