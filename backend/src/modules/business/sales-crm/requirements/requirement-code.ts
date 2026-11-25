import { randomBytes } from 'crypto';

/**
 * Requirement codes: `REQ-` plus 8 characters from a 32-letter alphabet without look-alikes, drawn from a CSPRNG.
 * The source derived the code from the id's first characters; Apex ids are cuids whose leading characters are a
 * timestamp, which leaks creation time and collides for requirements made in the same milliseconds (D12-7). The
 * `code` column is unique, so a collision (about 1 in 10^12 per pair) is retried by the creation service.
 */
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export const REQUIREMENT_CODE_PATTERN = /^REQ-[0-9A-HJKMNP-TV-Z]{8}$/;

export function newRequirementCode(): string {
  const bytes = randomBytes(8);
  let suffix = '';
  for (let i = 0; i < 8; i += 1) suffix += ALPHABET[bytes[i] & 31];
  return `REQ-${suffix}`;
}
