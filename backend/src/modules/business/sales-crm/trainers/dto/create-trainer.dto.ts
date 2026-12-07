import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsDateString, IsEmail, IsIn, IsInt, IsNumber, IsOptional, IsString, MaxLength, Min, MinLength } from 'class-validator';
import { TRAINER_AVAILABILITIES } from '../trainers.constants';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const blankToUndefined = ({ value }: { value: unknown }) => (typeof value === 'string' && value.trim() === '' ? undefined : typeof value === 'string' ? value.trim() : value);

/**
 * Ported from the standalone CRM (`CreateTrainerDto`). The owner is never accepted from the body: the creator becomes
 * the owner (D13-17). `dailyRate` is a commercial field (D13-3); only a `trainers.manage` caller reaches this route.
 */
export class CreateTrainerDto {
  @Transform(trim) @IsString() @MinLength(1) @MaxLength(200) fullName!: string;
  @Transform(trim) @IsEmail() @MaxLength(320) email!: string;
  @IsOptional() @Transform(blankToUndefined) @IsString() @MaxLength(50) phone?: string;
  @IsOptional() @Transform(blankToUndefined) @IsString() @MaxLength(150) location?: string;
  @IsArray() @ArrayMaxSize(100) @IsString({ each: true }) @MaxLength(150, { each: true }) technologies!: string[];
  @IsOptional() @IsArray() @ArrayMaxSize(100) @IsString({ each: true }) @MaxLength(150, { each: true }) trainingTopics?: string[];
  @IsOptional() @IsArray() @ArrayMaxSize(100) @IsString({ each: true }) @MaxLength(150, { each: true }) certifications?: string[];
  @IsOptional() @Transform(blankToUndefined) @IsString() @MaxLength(500) education?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) experienceYears?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) trainingExperienceYears?: number;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) dailyRate?: number;
  @IsOptional() @IsIn(TRAINER_AVAILABILITIES) availability?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(20) @IsString({ each: true }) @MaxLength(100, { each: true }) deliveryModes?: string[];
  @IsOptional() @IsArray() @ArrayMaxSize(50) @IsString({ each: true }) @MaxLength(150, { each: true }) preferredLocations?: string[];
  @IsOptional() @Transform(blankToUndefined) @IsDateString() availableFrom?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(100) @IsString({ each: true }) @MaxLength(150, { each: true }) previousClients?: string[];
}
