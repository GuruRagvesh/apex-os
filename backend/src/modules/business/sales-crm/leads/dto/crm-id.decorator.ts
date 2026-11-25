import { applyDecorators } from '@nestjs/common';
import { IsString, Matches, MaxLength, MinLength } from 'class-validator';

/**
 * Apex record ids are cuid strings, not UUIDs, so the source CRM's @IsUUID()
 * validators cannot be reused. Existence and scope are checked in the service;
 * this only rejects empty, oversized or odd-looking ids.
 */
export function IsCrmId() {
  return applyDecorators(IsString(), MinLength(1), MaxLength(64), Matches(/^[A-Za-z0-9_-]+$/, { message: 'must be a valid record id' }));
}
