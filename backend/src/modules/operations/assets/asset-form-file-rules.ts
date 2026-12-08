import { BadRequestException } from '@nestjs/common';

/**
 * Signatures and signed copies on asset forms (Block 7 item 4; schema proposal
 * 2.1 and 2.2). Pure rules, shared by the forms service (submit) and the form
 * files service (saved signatures, signed copies).
 *
 * Retention (owner decision, 7 Dec 2026): signatures and signed copies are kept
 * as long as the asset record. Nothing here deletes one; cancelling a form keeps
 * them, and the user lifecycle reassigns their owner instead of deleting them.
 */

/** How the employee signed. TICK_BOX is the acknowledgement tick box on its own. */
export const SIGNATURE_METHODS = ['DRAWN', 'TYPED', 'UPLOADED_COPY', 'TICK_BOX'] as const;
export type SignatureMethod = (typeof SIGNATURE_METHODS)[number];
/** What the employee may choose on the online form; UPLOADED_COPY comes from uploading a signed copy. */
export const ONLINE_SIGNATURE_METHODS = ['DRAWN', 'TYPED', 'TICK_BOX'] as const;

/** A signature image: PNG (a drawn signature is always PNG) or JPEG for an admin's uploaded one, 200 KB at most. */
export const SIGNATURE_MAX_BYTES = 200 * 1024;
export const SIGNATURE_TYPES = ['image/png', 'image/jpeg'] as const;

/** A signed copy of the form: PDF or image, 10 MB at most, 10 per form. */
export const SIGNED_COPY_MAX_BYTES = 10 * 1024 * 1024;
export const SIGNED_COPY_MAX_COUNT = 10;
export const SIGNED_COPY_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'] as const;

const PNG_DATA_URL = /^data:image\/png;base64,([A-Za-z0-9+/]+={0,2})$/;

/**
 * A drawn signature arrives as a canvas PNG data URL. It is decoded here and
 * stored as a file; the base64 text is never written to the database.
 */
export function decodePngDataUrl(value: unknown): Buffer {
  const match = typeof value === 'string' ? PNG_DATA_URL.exec(value.trim()) : null;
  if (!match) throw new BadRequestException('Draw your signature again: it did not arrive as a picture.');
  const buffer = Buffer.from(match[1], 'base64');
  if (!buffer.length) throw new BadRequestException('Draw your signature before you submit.');
  if (buffer.length > SIGNATURE_MAX_BYTES) throw new BadRequestException('The signature picture is too large. Clear it and sign again.');
  return buffer;
}

/** Names compared the way people type them: case, extra spaces and full stops ignored. */
export function sameName(a: string | null | undefined, b: string | null | undefined) {
  const norm = (value: string | null | undefined) => String(value ?? '').toLowerCase().replace(/[.\s]+/g, ' ').trim();
  return Boolean(norm(a)) && norm(a) === norm(b);
}

/** The line added to the acknowledgement when the employee signs by typing their name. */
export const typedSignatureLine = (name: string) => `Signed by typing the name "${name}".`;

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
