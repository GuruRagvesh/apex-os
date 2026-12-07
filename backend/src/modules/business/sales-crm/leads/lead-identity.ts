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

/** Primary then alternate phone rows; the two must differ. */
export function phoneRows(primary?: string | null, alternate?: string | null): Array<{ type: 'PRIMARY' | 'ALTERNATE'; normalizedPhone: string }> {
  const rows: Array<{ type: 'PRIMARY' | 'ALTERNATE'; normalizedPhone: string }> = [];
  if (primary?.trim()) rows.push({ type: 'PRIMARY', normalizedPhone: normalizePhone(primary) });
  if (alternate?.trim()) {
    const normalized = normalizePhone(alternate);
    if (rows.some((row) => row.normalizedPhone === normalized)) {
      throw new BadRequestException('Primary and alternate phone must be different');
    }
    rows.push({ type: 'ALTERNATE', normalizedPhone: normalized });
  }
  return rows;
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
