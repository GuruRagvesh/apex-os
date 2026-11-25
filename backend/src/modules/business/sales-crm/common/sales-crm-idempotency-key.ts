import { BadRequestException } from '@nestjs/common';

/**
 * Validates the optional `X-Idempotency-Key` header: 8 to 200 characters of letters, digits, dot, dash,
 * underscore or colon. Blank or absent means "no key" (the request is processed normally). Anything else is a
 * 400 before any database work, so a malformed key never reaches the idempotency table.
 */
export function parseIdempotencyKey(value?: string | null): string | undefined {
  if (value === undefined || value === null) return undefined;
  const trimmed = String(value).trim();
  if (!trimmed) return undefined;
  if (trimmed.length < 8 || trimmed.length > 200 || !/^[A-Za-z0-9._:-]+$/.test(trimmed)) {
    throw new BadRequestException('X-Idempotency-Key must be 8-200 characters of letters, digits, dot, dash, underscore or colon');
  }
  return trimmed;
}
