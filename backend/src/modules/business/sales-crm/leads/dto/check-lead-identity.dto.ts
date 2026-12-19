import { IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';

/** One value at a time: the phone, or (owner 2026-12-19) the e-mail or LinkedIn URL being typed. */
export class CheckLeadIdentityDto {
  @IsOptional() @IsString() @IsNotEmpty() @MaxLength(50) phone?: string;
  @IsOptional() @IsString() @IsNotEmpty() @MaxLength(320) email?: string;
  @IsOptional() @IsString() @IsNotEmpty() @MaxLength(500) linkedin?: string;
}
