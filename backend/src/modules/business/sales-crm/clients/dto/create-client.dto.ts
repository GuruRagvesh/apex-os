import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsDateString, IsEmail, IsNumber, IsOptional, IsString, IsUrl, MaxLength, Min, MinLength } from 'class-validator';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const blankToUndefined = ({ value }: { value: unknown }) => (typeof value === 'string' && value.trim() === '' ? undefined : typeof value === 'string' ? value.trim() : value);

/**
 * Ported from the standalone CRM (`dto/client.dto.ts`). The owner is never accepted from the body: the creator
 * becomes the owner and owners change only through the Database page (D13-17). `paymentTerms` and
 * `logisticsValue` are commercial fields (D13-3); only a `clients.manage` caller reaches this route.
 */
export class CreateClientDto {
  @Transform(trim) @IsString() @MinLength(1) @MaxLength(250) companyName!: string;
  @Transform(trim) @IsString() @MinLength(1) @MaxLength(150) industry!: string;
  @Transform(trim) @IsString() @MinLength(1) @MaxLength(50) classification!: string;
  @Transform(trim) @IsString() @MinLength(1) @MaxLength(30) status!: string;
  @IsOptional() @Transform(blankToUndefined) @IsString() @MaxLength(100) paymentTerms?: string;
  @IsOptional() @Transform(blankToUndefined) @IsUrl({ require_protocol: true }) @MaxLength(500) website?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(30) @IsString({ each: true }) @MaxLength(150, { each: true }) operatingLocations?: string[];
  @IsOptional() @Transform(blankToUndefined) @IsDateString() empanelledAt?: string;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) logisticsValue?: number;
  @Transform(trim) @IsString() @MinLength(1) @MaxLength(200) pocFullName!: string;
  @Transform(trim) @IsString() @MinLength(1) @MaxLength(150) pocDesignation!: string;
  @Transform(trim) @IsEmail() @MaxLength(320) pocEmail!: string;
  @IsOptional() @Transform(blankToUndefined) @IsString() @MaxLength(50) pocPhone?: string;
}
