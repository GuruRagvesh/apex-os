import { BadRequestException } from '@nestjs/common';
import { LeadEntryType } from './lead.constants';

// Ported from the standalone CRM (backend/src/leads/lead-identity.ts).

export interface LeadIdentityInput {
  entryType?: LeadEntryType;
  linkedin?: string;
  company?: string;
  poc?: string;
  email?: string;
  phone?: string;
}

export function leadEntryType(input: Pick<LeadIdentityInput, 'entryType'>): LeadEntryType {
  return input.entryType ?? 'STANDARD';
}

export function validateLeadIdentity(input: LeadIdentityInput): void {
  if (leadEntryType(input) === 'LINKEDIN') {
    if (!input.linkedin?.trim()) {
      throw new BadRequestException('LinkedIn ID or URL is required for LinkedIn leads');
    }
    return;
  }
  const missing = [
    ['company', input.company],
    ['poc', input.poc],
    ['email', input.email],
    ['phone', input.phone],
  ]
    .filter(([, value]) => !value?.trim())
    .map(([field]) => field);
  if (missing.length) {
    throw new BadRequestException(`Standard leads require: ${missing.join(', ')}`);
  }
}

/** `+` followed by 7 to 15 digits. */
export function normalizePhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15) {
    throw new BadRequestException('Phone number must contain 7 to 15 digits');
  }
  return `+${digits}`;
}

/**
 * The number a lead is unique by (owner 2026-12-19): the digits, where an Indian number is the same with or without +91 or a leading 0.
 * Other country codes stay part of the number. '' = not a phone number.
 */
export function phoneIdentity(value: string | null | undefined): string {
  const digits = (value ?? '').replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15) return '';
  return /^(?:(?:00)?91|0)(\d{10})$/.exec(digits)?.[1] ?? digits;
}

/** Every normalised form the same numbers may be stored in, for duplicate look-ups. */
export function samePhoneForms(normalized: readonly string[]): string[] {
  return [...new Set(normalized.flatMap((phone) => {
    const own = phoneIdentity(phone);
    return own.length === 10 ? [phone, `+${own}`, `+91${own}`, `+0${own}`] : [phone];
  }))];
}

/** Primary then alternate phone rows; the two must differ. */
export function phoneRows(primary?: string | null, alternate?: string | null): Array<{ type: 'PRIMARY' | 'ALTERNATE'; normalizedPhone: string }> {
  const rows: Array<{ type: 'PRIMARY' | 'ALTERNATE'; normalizedPhone: string }> = [];
  if (primary?.trim()) rows.push({ type: 'PRIMARY', normalizedPhone: normalizePhone(primary) });
  if (alternate?.trim()) {
    const normalized = normalizePhone(alternate);
    if (rows.some((row) => phoneIdentity(row.normalizedPhone) === phoneIdentity(normalized))) {
      throw new BadRequestException('Primary and alternate phone must be different');
    }
    rows.push({ type: 'ALTERNATE', normalizedPhone: normalized });
  }
  return rows;
}

const NO_LINKEDIN = new Set(['na', 'n/a', 'none', 'nil', 'no', 'unknown', 'linkedin']);

/**
 * The LinkedIn profile a lead is unique by (owner 2026-12-19). "https://www.linkedin.com/in/asha/?x=1", "in.linkedin.com/in/Asha" and the
 * plain ID "asha" are one profile. '' = no usable value.
 */
export function linkedinKey(value: string | null | undefined): string {
  let text = (value ?? '').normalize('NFKC').trim().toLowerCase();
  try { text = decodeURIComponent(text); } catch { /* keep the text as typed */ }
  if (!/[\p{L}\p{N}]/u.test(text) || NO_LINKEDIN.has(text)) return '';
  const at = text.lastIndexOf('linkedin.com');
  if (at < 0) return /^[^\s/@:.]+$/.test(text) ? `in/${text}` : text;
  const parts = text.slice(at + 'linkedin.com'.length).split(/[?#]/)[0].split('/').map((part) => part.trim()).filter(Boolean);
  if (parts.length < 2) return '';
  // A profile address may end in a language ("/in/asha/en"); the profile is the first two parts.
  return (parts[0] === 'in' || parts[0] === 'company' ? parts.slice(0, 2) : parts).join('/');
}

/** Lower-case, alphanumeric-only, single-spaced key used to flag company/contact duplicates. */
export function normalizeIdentityText(value: string): string {
  return value
    .normalize('NFKC')
    .trim()
    .toLocaleLowerCase('en-US')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
