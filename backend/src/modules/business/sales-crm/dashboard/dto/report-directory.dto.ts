import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsOptional, IsString, MaxLength } from 'class-validator';

/** Set or clear one or more of the caller's own states (liked, pinned, hidden) for the named directory items. */
export class UpdateDirectoryPreferencesDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100) @IsString({ each: true }) @MaxLength(80, { each: true }) ids!: string[];
  @IsOptional() @IsBoolean() liked?: boolean;
  @IsOptional() @IsBoolean() pinned?: boolean;
  @IsOptional() @IsBoolean() hidden?: boolean;
}

/** Delete report definitions. Only a report's owner may; built-in reports and analytics pages are never deleted. */
export class DeleteDirectoryItemsDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100) @IsString({ each: true }) @MaxLength(80, { each: true }) ids!: string[];
}
