import { BadRequestException } from '@nestjs/common';

/** A change reason must be real text (at least 3 characters once trimmed); stored text is capped at 1000 characters. */
export function requireSalesCrmReason(reason: string | null | undefined, message: string): string {
  const text = typeof reason === 'string' ? reason.trim() : '';
  if (text.length < 3) throw new BadRequestException(message);
  return text.slice(0, 1000);
}
