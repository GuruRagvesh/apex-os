import { Type } from 'class-transformer';
import { IsArray, IsIn, IsInt, IsObject, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { LEAD_ENTRY_TYPES, LEAD_PRIORITIES, LEAD_STAGES, type LeadEntryType } from '../lead.constants';
import { IsCrmId } from './crm-id.decorator';

/**
 * Create body, using the Apex field names the existing client sends
 * (leadStage, leadSource, score) plus the WP-05 source fields. String formats
 * are deliberately lenient (the current client sends empty strings for blank
 * optional fields); identity rules are enforced by validateLeadIdentity.
 */
export class CreateLeadDto {
  @IsOptional() @IsString() @MaxLength(200) company?: string;
  @IsOptional() @IsCrmId() companyId?: string;
  @IsOptional() @IsString() @MaxLength(200) poc?: string;
  @IsOptional() @IsString() @MaxLength(150) designation?: string;
  @IsOptional() @IsString() @MaxLength(320) email?: string;
  @IsOptional() @IsString() @MaxLength(50) phone?: string;
  @IsOptional() @IsString() @MaxLength(50) alternatePhone?: string;
  @IsOptional() @IsString() @MaxLength(200) location?: string;
  @IsOptional() @IsString() @MaxLength(500) linkedin?: string;
  @IsOptional() @IsString() @MaxLength(500) website?: string;
  @IsOptional() @IsIn(LEAD_STAGES) leadStage?: string;
  @IsOptional() @IsString() @MaxLength(100) leadSource?: string;
  @IsOptional() @IsIn(LEAD_PRIORITIES) priority?: string;
  @IsOptional() @IsIn(LEAD_ENTRY_TYPES) entryType?: LeadEntryType;
  @IsOptional() @IsCrmId() ownerId?: string;
  @IsOptional() @IsString() @MaxLength(200) headquarters?: string;
  @IsOptional() @IsString() @MaxLength(150) department?: string;
  @IsOptional() @IsString() @MaxLength(100) companySize?: string;
  @IsOptional() @IsString() @MaxLength(150) industry?: string;
  @IsOptional() @IsString() @MaxLength(200) serviceInterest?: string;
  @IsOptional() @IsArray() @IsString({ each: true }) technologies?: string[];
  @IsOptional() @IsString() @MaxLength(200) groupOwner?: string;
  @IsOptional() @IsString() @MaxLength(5000) initialNotes?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(100) score?: number;
  @IsOptional() @IsArray() @IsString({ each: true }) tags?: string[];
  @IsOptional() @IsObject() customFields?: Record<string, unknown>;
  @IsOptional() @IsString() @MaxLength(50) gender?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(150) age?: number;
  @IsOptional() @IsString() @MaxLength(150) customerSegment?: string;
  @IsOptional() @IsString() @MaxLength(200) partnerName?: string;
  @IsOptional() @IsString() @MaxLength(150) qualificationResult?: string;
  @IsOptional() @IsString() @MaxLength(150) branch?: string;
  @IsOptional() @IsString() @MaxLength(100) incomeRange?: string;
}
