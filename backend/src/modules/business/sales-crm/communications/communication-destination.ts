import { BadRequestException } from '@nestjs/common';
import { SALES_CRM_ERROR } from '../common/sales-crm-errors';
import { CommunicationChannel, DestinationClass } from './communication.constants';

/**
 * Destinations are chosen by reference, never by free text (plan 7.1): the client names `lead.email`, `lead.phone`,
 * `lead.alternatePhone` or `lead.phones:<id>`, and the server resolves the value from the lead it already loaded under
 * the caller's scope. A reference to another lead's phone entry simply does not resolve. Raw values never leave this
 * module except to the caller that validates them; records and responses carry the masked form only.
 */

export interface DestinationLead {
  email?: string | null;
  phone?: string | null;
  alternatePhone?: string | null;
  phones?: Array<{ id?: string; type?: string | null; normalizedPhone: string }> | null;
}

export interface ResolvedDestination {
  ref: string;
  class: DestinationClass;
  label: string;
  /** Raw value: used for validation and masking only. Never stored, logged or returned. */
  value: string | null;
  masked: string | null;
  valid: boolean;
}

/** Conservative RFC 5321 shape: local@domain.tld, at most 254 characters, no spaces. */
const EMAIL_SHAPE = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*\.[A-Za-z]{2,63}$/;
const PHONE_REF = /^lead\.phones:([A-Za-z0-9_-]{1,64})$/;

export function isValidEmailDestination(value: string | null | undefined): boolean {
  return typeof value === 'string' && value.length <= 254 && EMAIL_SHAPE.test(value);
}

/** Digits only after stripping spaces, `+`, `-`, `(`, `)`; 10 to 15 digits (source rule, no country-code guessing). */
export function whatsappDigits(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null;
  const stripped = value.replace(/[\s+\-()]/g, '');
  return /^\d{10,15}$/.test(stripped) ? stripped : null;
}

export function maskEmail(value: string | null | undefined): string | null {
  if (!isValidEmailDestination(value)) return null;
  const [local, domain] = (value as string).split('@');
  const dot = domain.lastIndexOf('.');
  const host = domain.slice(0, dot);
  const tld = domain.slice(dot);
  return `${local.charAt(0)}***@${host.charAt(0)}***${tld}`;
}

export function maskPhone(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null;
  const digits = value.replace(/\D/g, '');
  if (digits.length < 4) return null;
  return `******${digits.slice(-4)}`;
}

function invalidDestination(message = 'The selected destination is not valid for this channel.'): BadRequestException {
  // The value is never echoed.
  return new BadRequestException({ code: SALES_CRM_ERROR.COMMUNICATION_DESTINATION_INVALID, message });
}

/** Every destination the lead offers for a channel (used by the context route). Teams has no lead destination. */
export function listDestinations(lead: DestinationLead, channel: CommunicationChannel): ResolvedDestination[] {
  if (channel === 'teams') return [];
  if (channel === 'email') {
    const email = lead.email?.trim() || null;
    return [{ ref: 'lead.email', class: 'lead_email', label: 'Lead email', value: email, masked: maskEmail(email), valid: isValidEmailDestination(email) }];
  }
  const phone = (ref: string, klass: DestinationClass, label: string, raw: string | null | undefined): ResolvedDestination => {
    const value = raw?.trim() || null;
    const valid = whatsappDigits(value) !== null;
    return { ref, class: klass, label, value, masked: valid ? maskPhone(value) : null, valid };
  };
  return [
    phone('lead.phone', 'lead_phone', 'Lead phone', lead.phone),
    phone('lead.alternatePhone', 'lead_alternate_phone', 'Alternate phone', lead.alternatePhone),
    ...(lead.phones ?? []).filter((row) => row.id).map((row) => phone(`lead.phones:${row.id}`, 'lead_phone_entry', `Phone (${String(row.type ?? 'other').toLowerCase()})`, row.normalizedPhone)),
  ];
}

/**
 * Resolves and validates one destination reference for email or WhatsApp. Throws 400
 * SALES_CRM_COMMUNICATION_DESTINATION_INVALID when the reference is unknown, belongs to another channel, does not
 * belong to this lead, or the value fails the channel's shape rule.
 */
export function resolveDestination(lead: DestinationLead, channel: Exclude<CommunicationChannel, 'teams'>, ref: string | undefined | null): ResolvedDestination {
  if (typeof ref !== 'string' || !ref) throw invalidDestination('A destination is required for this channel.');
  if (channel === 'email' && ref !== 'lead.email') throw invalidDestination();
  if (channel === 'whatsapp' && !(ref === 'lead.phone' || ref === 'lead.alternatePhone' || PHONE_REF.test(ref))) throw invalidDestination();
  const match = listDestinations(lead, channel).find((destination) => destination.ref === ref);
  if (!match || !match.value || !match.valid) throw invalidDestination();
  return match;
}
